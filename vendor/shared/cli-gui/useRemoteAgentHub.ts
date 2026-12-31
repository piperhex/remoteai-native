import { useCallback, useLayoutEffect, useMemo } from 'react';
import type { AgentView } from '../chat/discovery/agentContext';
import { useAgentTurn } from '../chat/discovery/useAgentTurn';
import { currentRunningTurn } from '../chat/runningTurn';
import type { ChatState } from '../remote-chat/client/types';
import type { ChatController } from '../remote-chat/client/controller';
import { queueProps } from '../remote-chat/client/queueProps';
import { PROJECT_PREFIX } from '../remote-chat/projectComputer';
import { MODEL_CATALOG_TIMEOUT, type ComposerSettings } from '../remote-chat/composer';
import { useAgentHub } from './useAgentHub';
import { useCliGui } from './context';
import { sessionKey } from './threadLinks';
import { hubSpeedThreadId } from './hubSession';

export function useRemoteAgentHub(state: ChatState, controller: ChatController, document?: AgentView) {
  const turn = useAgentTurn(document, controller, state);
  const id = state.selected?.id;
  const { state: cli } = useCliGui()!;
  const restoring = !id && document?.session.threadId;
  const draftScope = restoring ? document.session.drafts.thread(restoring)
    : cli.origin ? controller.hubDraftScope(sessionKey(cli.origin)) : state.draftScope;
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
    recoveredDrafts: controller.messageEditor.recoveredDrafts,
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
  const speedId = hubSpeedThreadId(cli, hub.id);
  const agentRoute = hub.external && speedId ? speedId : undefined;
  useLayoutEffect(() => {
    if (!agentRoute) return;
    controller.selectAgentRoute(agentRoute);
    return () => controller.selectAgentRoute();
  }, [controller, state.ready, agentRoute]);
  const agent = state.agentSpeed?.threadId === agentRoute ? state.agentSpeed : undefined;
  const speed = agentRoute ? agent?.value : speedId === (id ?? null) ? state.settings.speed : undefined;
  const settings = hub.external ? { ...state.settings, model: cli.model, effort: cli.effort, speed }
    : speed === state.settings.speed ? state.settings : { ...state.settings, speed };
  const updateSettings = async (selection: Partial<ComposerSettings>) => {
    if (!hub.external) return controller.setSettings(selection);
    if (selection.speed && agentRoute) return controller.setAgentSpeed(agentRoute, selection.speed);
    if (selection.speed && speedId === null) return controller.setSettings({ speed: selection.speed });
    if (agent?.error && agentRoute) return controller.selectAgentRoute(agentRoute);
    if (!selection.model && selection.effort === undefined) return;
    hub.controller.patch({ model: selection.model ?? cli.model, effort: selection.effort ?? cli.effort });
  };
  const refreshModels = async () => {
    if (!hub.external || cli.catalog?.usesGuiModels) return controller.refreshModels();
    await hub.controller.refresh();
    await hub.controller.loadCatalog();
  };
  const archived = cli.origin?.archived ?? state.selectedArchived;
  const sideChat = state.sideChatSupported && !document && !hub.external && !cli.origin && !archived
    ? { client: controller.sideChat, parentId: hub.codexId, connected: state.ready,
      settings: state.settings, models: state.models, enhanced: state.sideChatInputs === true,
      accessSupported: state.sideChatAccess === true && !hub.cwd.startsWith(PROJECT_PREFIX),
      dictation: controller.dictation,
      mode: state.mode, loadImage: controller.imagePreview, refreshModels }
    : undefined;
  const accountCatalog = !hub.external || cli.catalog?.usesGuiModels;
  const catalogTimedOut = accountCatalog && state.settingsError === MODEL_CATALOG_TIMEOUT;
  const settingsError = !hub.external || speedId === null || catalogTimedOut
    ? state.settingsError : agent?.error ?? '';
  const send = document ? turn.send : hub.send;
  const composer = {
    planModeSupported: state.planModeSupported === true,
    threadId: hub.id, draftScope, cwd: hub.cwd, models: hub.external ? hub.models : state.models,
    selection: settings, updateSettings, refreshModels,
    ready: state.ready && !archived, sending: state.sending || cli.busy || turn.busy,
    running: !!runningTurn || hub.running, send, interrupt: hub.interrupt,
    queue: hub.external ? hub.queue : queue,
    tokenUsage: hub.external ? undefined : state.selected?.tokenUsage,
    settingsBusy: !!state.workspaceBusy || !hub.ready || Boolean(agent?.busy || (accountCatalog && state.settingsBusy)),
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
  const cliEditor = hub.cliEditor && !state.olderView ? { ...hub.cliEditor,
    disabled: hub.cliEditor.disabled || !state.ready || Boolean(state.historyOffline) } : undefined;
  return { ...hub, sideChat, cliEditor, send, composer, settingsError, runningTurn, imagePreview, details, archived,
    draftScope, workspace, loadNewer, showLatest };
}
