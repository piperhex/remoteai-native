import { useLayoutEffect, useMemo } from 'react';
import { getGuiToolWatch, withGuiToolWatch } from '../remote-chat/toolUpdates';
import type { Item, MessageInput, Model, Thread } from '../conversation/types';
import type { SendInput } from '../remote-chat/client/types';
import { useCliGui } from './context';
import type { QueueProps } from '../remote-chat/client/queueProps';
import { cliErrorText } from './errors';
import { canQueue, canSendExternal, externalSession, hubLink, hubTarget } from './hubSession';
import type { CodexDispatch } from './hubDispatch';
import { sessionKey } from './threadLinks';
import { conversationThread, timelineTurns } from './threadTimeline';
import { handoffContext } from './handoff';
import { lastClaudeMessage, type CliMessageEditor } from './sessionActions';
import { lastUserMessage } from '../chat/latestUserMessage';
import { cliPickerModels } from './modelSelection';

interface Host extends CodexDispatch {
  recoveredDrafts: Map<string, MessageInput>;
  id?: string;
  accountModels?: Model[];
  cwd: string;
  locked: boolean;
  select: (id?: string) => void;
  interrupt: () => Promise<void>;
  loadOlder: () => Promise<unknown>;
  toolDetails: (target: NonNullable<Item['detailsRef']>) => Promise<{ item: Item }>;
}

/** All surfaces retain their own Codex view and composer. Only session selection, input and history are adapted. */
export function useAgentHub(host: Host) {
  const { state, controller } = useCliGui()!;
  const { origin, selected, history, companion, engine, olderView, catalog, busy } = state;
  const link = hubLink(state);
  const codexId = origin ? link?.sessions.codex : host.id;
  const codex = codexId === host.thread?.id ? host.thread : null;
  const cwd = origin?.cwd ?? host.cwd;
  const external = engine !== 'codex';
  const attached = !!origin || !!link;
  useLayoutEffect(() => {
    if (external && catalog?.usesGuiModels && host.accountModels) controller.syncGuiModels(host.accountModels);
  }, [controller, external, catalog, host.accountModels]);
  useLayoutEffect(() => {
    controller.followCodex(host.id, cwd, host.locked);
  }, [controller, host.id, cwd, host.locked, state.codexId, origin?.id]);
  useLayoutEffect(() => {
    if (origin && !busy && codexId !== host.id) host.select(codexId);
  }, [origin?.id, busy, codexId, host.id, host.select]);
  const thread = useMemo(() => conversationThread({ codex, link,
    history: olderView?.session.engine === history?.session.engine ? olderView : history,
    companion: olderView?.session.engine === companion?.session.engine ? olderView : companion }),
    [codex, olderView, history, companion, link]);
  const id = origin ? sessionKey(origin) : host.id ?? null;
  const models = useMemo(() => cliPickerModels(catalog?.models ?? []), [catalog]);
  const target = hubTarget(state);
  const session = external ? externalSession(state, engine) ?? null : null;
  const running = session?.status === 'running';
  const hasOlder = olderView ? olderView.hasOlder
    : Boolean(history?.hasOlder || companion?.hasOlder || (codex && host.hasOlder));
  const loadOlder = async () => {
    if (olderView || history?.hasOlder) return controller.loadOlder();
    if (companion?.hasOlder) return controller.loadOlder(true);
    if (codex && host.hasOlder) return host.loadOlder();
  };
  const toolDetails = useMemo(() => withGuiToolWatch((target: NonNullable<Item['detailsRef']>) => {
    if (target.threadId === history?.session.id || target.threadId === companion?.session.id) {
      return controller.loadToolDetails(target);
    }
    return host.toolDetails(target);
  }, getGuiToolWatch(host.toolDetails)), [controller, host.toolDetails, history?.session.id, companion?.session.id]);
  const send = (input: SendInput) => {
    const latest = controller.getSnapshot();
    // File reads and dictation can complete after navigation. Never deliver the old input to the new thread.
    if (latest.engine !== engine || latest.origin?.id !== origin?.id || latest.origin?.engine !== origin?.engine
      || latest.codexId !== state.codexId || latest.cwd !== state.cwd || latest.selected?.id !== selected?.id
      || hubLink(latest)?.segments.length !== link?.segments.length || codexId !== host.id
      || (attached && latest.loading)) return Promise.resolve(false);
    return controller.submit(input, { ...host, thread: codex });
  };
  const interrupt = async () => {
    if (!external) return host.interrupt();
    if (session && running) await controller.act({ action: 'stop', engine: session.engine, id: session.id });
  };
  const queueEnabled = canQueue(state);
  const queue: QueueProps | undefined = session && (queueEnabled
    || history?.session.id === session.id && history.queue?.length) ? {
    disabled: !queueEnabled || busy || state.loading || session.archived, running, waitForIdle: true,
    messages: (history?.queue ?? []).map(item => item.error ? { ...item, error: cliErrorText(item.error) } : item),
    act: async (command, messageId) => {
      await controller.queueAction({ action: 'queue', engine: session.engine, id: session.id, command, messageId });
    },
    take: messageId => controller.queueAction({ action: 'queue', engine: session.engine, id: session.id,
      command: 'queueTake', messageId }),
  } : undefined;
  const codexActions = !external && !origin && (!attached || thread?.turns?.at(-1) === codex?.turns?.at(-1));
  const last = lastClaudeMessage(state);
  const visible = last && lastUserMessage({ turns: thread?.turns ?? [] });
  const cliEditor: CliMessageEditor | undefined = last && visible?.turnId === last.target.turnId
    && visible.item.id === last.target.itemId ? {
      target: last.target, cwd, disabled: last.disabled || codexId !== host.id,
      submit: edit => controller.editMessage(edit, {
        recovered: host.recoveredDrafts,
        context: link && handoffContext(timelineTurns({ codex, link, history, companion }).slice(0, -1), 'claude',
          Boolean(host.hasOlder || history?.hasOlder || companion?.hasOlder)),
      }),
    } : undefined;
  return { state, controller, queue, codexActions, cliEditor, attached, external, engine, id, cwd, thread, session,
    target, models, codexId,
    installed: engine === 'codex' || state.runtime[engine]?.status === 'ready',
    ready: (!external || canSendExternal(state))
      && !state.loading && (!attached || codexId === host.id),
    loading: state.loading || Boolean(origin && codexId !== host.id),
    send, interrupt, running, hasOlder, loadOlder, toolDetails };
}

export type AgentHub = ReturnType<typeof useAgentHub>;
