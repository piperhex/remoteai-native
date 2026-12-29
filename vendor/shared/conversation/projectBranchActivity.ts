import { projectIdentity } from '../chat/projectPaths';
import { currentRunningTurn } from '../chat/runningTurn';
import type { CliState } from '../cli-gui/controller';
import { sessionBusy } from '../cli-gui/hubSession';
import type { ChatState } from '../remote-chat/client/types';
import { projectLocation } from '../remote-chat/projectComputer';
import type { SidebarSnapshot } from '../remote-chat/sidebar';
import { localRunningConversations, remoteRunningConversations } from './runningConversationEntries';
import type { GuiState } from './types';

type AgentActivity = Pick<CliState, 'sessions'> & Partial<Pick<CliState, 'origin' | 'selected' | 'companion'>>;

function projectMatcher(key: string) {
  const location = projectLocation(key);
  const normalize = (path: string) => projectIdentity(path).replace(/([^/])\/+$/, '$1');
  const identity = normalize(location?.cwd ?? key);
  return (path?: string) => {
    if (!path) return false;
    const other = projectLocation(path);
    return other?.deviceId === location?.deviceId && normalize(other?.cwd ?? path) === identity;
  };
}

function agentRunning(matches: ReturnType<typeof projectMatcher>, cli?: AgentActivity) {
  if (!cli) return false;
  return [cli.selected, cli.origin, cli.companion?.session, ...cli.sessions]
    .some(session => sessionBusy(session) && matches(session?.cwd));
}

function pending(state: GuiState | ChatState, belongs: (id?: string | null) => boolean) {
  return belongs(state.compacting) || state.approvals.some(event => belongs(event.params.threadId))
    || Object.values(state.goals ?? {}).some(goal => goal?.status === 'active' && belongs(goal.threadId));
}

/** The sidebar also knows about tasks outside the loaded page. The host checks the canonical worktree at write time. */
export function localProjectRunning(key: string, state: GuiState, sidebar: SidebarSnapshot, cli?: AgentActivity) {
  if (!key) return false;
  const matches = projectMatcher(key);
  const active = (id?: string | null) => !!id && matches(state.projectOverrides[id] ?? state.conversations[id]?.thread.cwd
    ?? sidebar.threads[id]?.cwd ?? state.threads.find(thread => thread.id === id)?.cwd);
  return pending(state, active) || active(state.pendingRequest?.threadId)
    || localRunningConversations(state, sidebar).some(entry => matches(entry.cwd)) || agentRunning(matches, cli);
}

export function remoteProjectRunning(key: string, state: ChatState, cli?: AgentActivity) {
  if (!key) return false;
  const matches = projectMatcher(key);
  const active = (id?: string | null) => !!id && matches(state.sidebar.threads[id]?.cwd
    ?? (state.selected?.id === id ? state.selected : state.threads.find(thread => thread.id === id))?.cwd);
  return pending(state, active) || (!!currentRunningTurn(state.selected?.turns) && active(state.selected?.id))
    || remoteRunningConversations(state).some(entry => matches(entry.cwd)) || agentRunning(matches, cli);
}
