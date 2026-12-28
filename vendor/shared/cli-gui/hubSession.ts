import { isMessageQueueEnabled } from '../chat/messageQueueSettings';
import type { CliState } from './controller';
import type { AgentSession, CliHistory, CliSession, ExternalEngine, GuiEngine, ThreadLink } from './types';
import { activeSession, externalEngines, linkSession, sessionLink } from './threadLinks';

export function hubRoot(state: CliState): AgentSession | undefined {
  if (state.origin) return { engine: state.origin.engine, id: state.origin.id };
  if (state.codexId) return { engine: 'codex', id: state.codexId };
  if (state.selected) return { engine: state.selected.engine, id: state.selected.id };
}

export function hubLink(state: CliState) {
  return sessionLink(state.links ?? [], hubRoot(state));
}

export function hubSource(state: CliState) {
  const link = hubLink(state);
  return link ? activeSession(link) : hubRoot(state);
}

/** A disconnected view can retain its selection and catalog while the live history is detached. */
export function activeClaudeSession(state: CliState) {
  const { selected, history } = state;
  const source = hubSource(state);
  if (state.engine === 'claude' && source?.engine === 'claude' && selected?.engine === 'claude'
    && selected.id === source.id && history?.session.engine === 'claude' && history.session.id === source.id
    && !state.olderView && !state.origin?.archived && !selected.archived) return selected;
}

export function hubTarget(state: CliState, engine = state.engine) {
  const link = hubLink(state);
  const root = hubRoot(state);
  return link ? linkSession(link, engine) : root?.engine === engine ? root : undefined;
}

export function externalSession(state: CliState, engine: GuiEngine) {
  const target = hubTarget(state, engine);
  if (!target) return undefined;
  return [state.selected, state.companion?.session, state.origin, ...state.sessions]
    .find(session => session?.engine === engine && session.id === target.id);
}

/** UI thread IDs are stable draft keys. Host operations must use the matching provider's native ID. */
export function hubServiceIds(state: CliState | null | undefined, threadId: string | null) {
  const codexId = state?.origin ? hubTarget(state, 'codex')?.id ?? null : threadId;
  if (state && state.engine !== 'codex') {
    return { codexId, contextId: null, metricsId: externalSession(state, state.engine)?.metricsSessionId ?? null };
  }
  return { codexId, contextId: codexId, metricsId: codexId };
}

/** Only a fresh conversation may change the draft. Direct providers have no GUI proxy route. */
export function hubSpeedThreadId(state: CliState | null | undefined, threadId: string | null) {
  const { metricsId } = hubServiceIds(state, threadId);
  if (metricsId) return metricsId;
  if (threadId || state?.origin || state?.selected) return undefined;
  if (state && state.engine !== 'codex' && !state.catalog?.usesGuiModels) return undefined;
  return null;
}

export function sessionBusy(session?: CliSession | null) {
  return !!(session && (session.status === 'running' || session.permissionCount || session.permissions.length));
}

export function switchBlocked(state: CliState) {
  return Boolean(state.busy || state.loading || state.olderView || state.locked
    || state.selected?.archived || state.origin?.archived
    || sessionBusy(state.selected) || sessionBusy(state.companion?.session)
    || state.history?.queue?.length || state.companion?.queue?.length
    || (hubRoot(state) && !state.links));
}

export function sessionHistory(state: CliState, engine: ExternalEngine): CliHistory | undefined {
  return [state.history, state.companion].find(page => page?.session.engine === engine) ?? undefined;
}

/** Preserve already loaded pages across picker changes and while attaching a fresh provider. */
export function selectLinkedHistory(state: CliState, link: ThreadLink, created?: CliSession) {
  const last = [...link.segments].reverse().find(step => step.engine !== 'codex')!;
  const engine = last.engine as ExternalEngine;
  const other = externalEngines.find(value => value !== engine)!;
  const session = (value: ExternalEngine) => {
    const id = link.sessions[value];
    if (!id) return undefined;
    return [created, state.selected, state.companion?.session, state.origin, ...state.sessions]
      .find(item => item?.engine === value && item.id === id);
  };
  const page = (value: ExternalEngine) => {
    const previous = sessionHistory(state, value);
    return previous && previous.session.id === link.sessions[value] ? previous : undefined;
  };
  const selected = session(engine) ?? null;
  return { selected, history: page(engine) ?? null, companion: page(other), olderView: undefined };
}

export function canQueue(state: CliState) {
  const { selected, engine, history } = state;
  return engine !== 'codex' && selected?.engine === engine && hubSource(state)?.engine === engine
    && !!state.runtime[engine]?.queueV1 && !selected.permissions.length && !selected.permissionCount
    && (!!history?.queue?.length || isMessageQueueEnabled());
}

export function canSendExternal(state: CliState) {
  return state.engine !== 'codex' && !state.busy && !state.loading && !state.olderView && !state.origin?.archived
    && !state.selected?.archived && (!sessionBusy(state.selected) || canQueue(state))
    && !sessionBusy(state.companion?.session)
    && state.catalog?.status === 'ready' && state.runtime[state.engine]?.status === 'ready';
}
