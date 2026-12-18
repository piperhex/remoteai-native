import { useCallback, useMemo } from 'react';
import { currentRunningTurn } from '../chat/runningTurn';
import type { ChatState } from '../remote-chat/client/types';
import type { ChatController } from '../remote-chat/client/controller';
import { queueProps } from '../remote-chat/client/queueProps';
import { MODEL_CATALOG_TIMEOUT, type ComposerSettings } from '../remote-chat/composer';
import { useAgentHub } from './useAgentHub';
import { useCliGui } from './context';
import { sessionKey } from './threadLinks';

export function useRemoteAgentHub(state: ChatState, controller: ChatController) {
  const id = state.selected?.id;
  const { state: cli } = useCliGui()!;
  const draftScope = cli.origin ? controller.hubDraftScope(sessionKey(cli.origin)) : state.draftScope;
  const queue = queueProps(state, controller);
  const locked = Boolean(state.sending || state.selectedArchived || state.compacting || state.workspaceBusy
    || state.queueBusy || state.goalBusy || queue.running || queue.messages.length
    || state.historyLoading || state.historyLoadingMore || state.olderView
    || state.approvals.some(event => event.params.threadId === id));
  const select = useCallback((id?: string) => {
    if (!id) return controller.back();
    void controller.openRecoveryThread(id);
  }, [controller]);
  const hub = useAgentHub({ id, cwd: state.selected?.cwd ?? state.draftProject?.cwd ?? '', locked,
    accountModels: state.settingsBusy ? undefined : state.models,
    thread: state.selected, hasOlder: state.historyHasMore, loadOlder: () => controller.loadOlder(),
    toolDetails: controller.toolDetails, interrupt: () => controller.interrupt(), select,
    create: cwd => controller.createHubThread(cwd, draftScope ?? ''), claimDraft: controller.claimHubDraft,
    selected: () => controller.snapshot().selected?.id,
    send: (input, context) => context ? controller.sendHandoff(input, context) : controller.enqueueMessage(input) });
  const imagePreview = useCallback((...args: Parameters<ChatController['imagePreview']>) => {
    const [threadId, source] = args;
    if (hub.controller.imageOwner(source)) return hub.controller.loadImage(threadId, source);
    return controller.imagePreview(hub.codexId ?? threadId, source, args[2], args[3]);
  }, [controller, hub.controller, hub.codexId]);
  const details = useMemo(() => ({ toolDetails: hub.toolDetails, processDetails: controller.processDetails }),
    [hub.toolDetails, controller]);
  const runningTurn = currentRunningTurn(hub.thread?.turns);
  const settings = hub.external ? { ...state.settings, model: cli.model, effort: cli.effort } : state.settings;
  const updateSettings = async (selection: Partial<ComposerSettings>) => {
    if (!hub.external) return controller.setSettings(selection);
    hub.controller.patch({ model: selection.model ?? cli.model, effort: selection.effort ?? cli.effort });
  };
  const refreshModels = async () => {
    if (!hub.external || cli.catalog?.usesGuiModels) return controller.refreshModels();
    await hub.controller.refresh();
    await hub.controller.loadCatalog();
  };
  const archived = cli.origin?.archived ?? state.selectedArchived;
  const accountCatalog = !hub.external || cli.catalog?.usesGuiModels;
  const settingsError = !hub.external || (accountCatalog && state.settingsError === MODEL_CATALOG_TIMEOUT)
    ? state.settingsError : '';
  const composer = {
    threadId: hub.id, draftScope, cwd: hub.cwd, models: hub.external ? hub.models : state.models,
    selection: settings, updateSettings, refreshModels,
    ready: state.ready && !archived, sending: state.sending || cli.busy,
    running: !!runningTurn || hub.running, send: hub.send, interrupt: hub.interrupt,
    queue: hub.external ? hub.queue : queue,
    tokenUsage: hub.external ? undefined : state.selected?.tokenUsage,
    settingsBusy: !!state.workspaceBusy || !hub.ready || Boolean(accountCatalog && state.settingsBusy),
    interrupted: !hub.external && hub.thread?.turns?.at(-1)?.status === 'interrupted',
  };
  const workspace = hub.attached ? { cwd: hub.cwd, disabled: true,
    branchDisabled: cli.busy || archived || !!runningTurn || !!hub.session?.permissions.length,
    choose: () => {} } : undefined;
  const loadNewer = state.olderView ? controller.loadNewer : cli.olderView && hub.controller.loadNewer;
  const showLatest = useCallback(() => {
    controller.showLatest();
    if (hub.attached) hub.controller.showLatest();
  }, [controller, hub.attached, hub.controller]);
  return { ...hub, composer, settingsError, runningTurn, imagePreview, details, archived, draftScope,
    workspace, loadNewer, showLatest };
}
