import type { CliState } from '../cli-gui/controller';
import { sessionBusy } from '../cli-gui/hubSession';
import { rootSession, sessionKey } from '../cli-gui/threadLinks';
import type { GuiState, Thread } from './types';
import type { ChatState } from '../remote-chat/client/types';
import type { SidebarSnapshot } from '../remote-chat/sidebar';
import { threadPresentation } from '../remote-chat/sidebar';

export interface RunningConversation {
  id: string;
  title: string;
  cwd: string;
  projectName?: string;
  needsInput: boolean;
}

/** A running provider can be a hidden backing session. Navigation and titles still belong to its original row. */
export function linkedRunningConversations(entries: RunningConversation[], threads: Thread[] = [], cli?: CliState) {
  const sessions = new Map((cli?.sessions ?? []).map(session => [sessionKey(session), session]));
  if (cli?.origin) sessions.set(sessionKey(cli.origin), cli.origin);
  if (cli?.selected) sessions.set(sessionKey(cli.selected), cli.selected);
  const roots = new Map<string, string>();
  for (const link of cli?.links ?? []) {
    const root = sessionKey(rootSession(link));
    for (const engine of ['codex', 'claude', 'gemini'] as const) {
      const id = link.sessions[engine];
      if (id) roots.set(sessionKey({ engine, id }), root);
    }
  }
  const native = new Map(threads.map(thread => [thread.id, thread]));
  const running = new Map<string, RunningConversation & { metricsId?: string }>();
  const add = (entry: RunningConversation, metricsId?: string) => {
    const id = roots.get(entry.id) ?? entry.id;
    const original = sessions.get(id);
    const thread = native.get(id);
    running.set(id, { ...entry, id, metricsId, needsInput: entry.needsInput || !!running.get(id)?.needsInput,
      title: id === entry.id ? entry.title : original?.title || thread?.name || thread?.preview || entry.title,
      cwd: original?.cwd ?? entry.cwd });
  };
  for (const entry of entries) add(entry, entry.id);
  for (const [id, session] of sessions) {
    if (!sessionBusy(session)) continue;
    add({ id, title: session.title, cwd: session.cwd,
      needsInput: Boolean(session.permissionCount || session.permissions.length) }, session.metricsSessionId);
  }
  return { items: [...running.values()], sessions };
}

function sidebarEntries(sidebar: SidebarSnapshot) {
  return new Map(Object.entries(sidebar.threads).filter(([, thread]) => thread.running)
    .map(([id, thread]) => [id, { id, title: thread.title, cwd: thread.cwd,
      projectName: thread.projectName, needsInput: false } as RunningConversation]));
}

/** Include cached live conversations even when the sidebar is filtered or paginated. */
export function localRunningConversations(state: GuiState, sidebar: SidebarSnapshot): RunningConversation[] {
  const entries = sidebarEntries(sidebar);
  const threads = new Map(state.threads.map(thread => [thread.id, thread]));
  Object.values(state.conversations).forEach(value => threads.set(value.thread.id, value.thread));
  for (const [id, thread] of threads) {
    const active = Boolean(state.conversations[id]?.activeTurn) || state.pendingRequest?.threadId === id;
    if (!active && !(sidebar.threads[id]?.running ?? thread.status?.type === 'active')) {
      entries.delete(id);
      continue;
    }
    entries.set(id, { id, title: thread.name || thread.preview || sidebar.threads[id]?.title || '',
      cwd: state.projectOverrides[id] ?? thread.cwd, projectName: sidebar.threads[id]?.projectName,
      needsInput: false });
  }
  return [...entries.values()].map(entry => ({ ...entry,
    needsInput: state.approvals.some(event => event.params.threadId === entry.id) }));
}

export function remoteRunningConversations(state: ChatState): RunningConversation[] {
  const entries = sidebarEntries(state.sidebar);
  const threads = new Map<string, Thread>(state.threads.map(thread => [thread.id, thread]));
  if (state.selected) threads.set(state.selected.id, state.selected);
  for (const [id, thread] of threads) {
    const presentation = threadPresentation(thread, state.sidebar);
    if (!presentation.running) {
      entries.delete(id);
      continue;
    }
    entries.set(id, { id, title: presentation.title, cwd: presentation.cwd,
      projectName: presentation.projectName, needsInput: false });
  }
  return [...entries.values()].map(entry => ({ ...entry,
    needsInput: state.approvals.some(event => event.params.threadId === entry.id) }));
}
