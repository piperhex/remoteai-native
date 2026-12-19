import { defaultText } from '../localization/messages';
import type { Thread } from './client/types';
import { orderThreadsByActivity } from '../chat/threadOrder';
import { groupByProject, projectDisplayPath, projectIdentity } from '../chat/projectPaths';

export const SIDEBAR_EVENT = 'chat/sidebar/updated';
export type ThreadReadReceipt = import('../conversation/types').ThreadReadState;
export interface SidebarThread {
  cwd: string;
  projectName: string;
  title: string;
  running: boolean;
}
export interface SidebarSnapshot {
  projects?: import('../chat/directory/projects').ProjectEntry[];
  /** Account-wide total supplied with a paginated directory snapshot. */
  unreadCount?: number;
  grouping?: import('../chat/groups/model').Grouping;
  revision: number;
  pins?: string[];
  pinnedProjects?: string[];
  threads: Record<string, SidebarThread>;
  readState: Record<string, ThreadReadReceipt>;
}
export const emptySidebar = (): SidebarSnapshot => ({ revision: -1, threads: {}, readState: {} });

export function unreadConversationCount(sidebar: Pick<SidebarSnapshot, 'readState' | 'unreadCount'>): number {
  return sidebar.unreadCount ?? Object.values(sidebar.readState).filter(receipt => receipt.unread).length;
}

export function threadPresentation(thread: Thread, sidebar: SidebarSnapshot, translate = defaultText) {
  const entry = sidebar.threads[thread.id];
  const cwd = projectDisplayPath(entry?.cwd ?? thread.cwd);
  return {
    cwd, title: entry?.title || thread.name || thread.preview || translate("client.chat.newChat"),
    projectName: entry?.projectName || cwd?.split(/[\\/]/).filter(Boolean).at(-1) || translate("client.chat.recent"),
    running: thread.agentActivity?.running ?? entry?.running ?? (thread.status?.type === 'active'
      || thread.turns?.some((turn) => turn.status === 'inProgress') === true),
    unread: sidebar.readState[thread.id]?.unread ?? false,
  };
}

export function orderSidebarThreads(threads: readonly Thread[], sidebar: SidebarSnapshot) {
  return orderThreadsByActivity(threads, {
    isRunning: thread => threadPresentation(thread, sidebar).running,
    isPinned: thread => Boolean(sidebar.pins?.includes(thread.id)),
  });
}

export function projectThreadGroups(threads: Thread[], sidebar: SidebarSnapshot) {
  const pins = new Set(sidebar.pinnedProjects?.map(projectIdentity));
  const groups = groupByProject(threads, thread => sidebar.threads[thread.id]?.cwd ?? thread.cwd);
  return groups.map(({ cwd, data }) => ({
    cwd, label: threadPresentation(data[0], sidebar).projectName, data: orderSidebarThreads(data, sidebar),
  })).sort((left, right) => Number(pins.has(projectIdentity(right.cwd))) - Number(pins.has(projectIdentity(left.cwd))));
}
