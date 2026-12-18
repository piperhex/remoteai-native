import { defaultText } from '../localization/messages';
import type { Thread } from './client/types';
import { orderThreadsByActivity } from '../chat/threadOrder';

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
  const cwd = entry?.cwd ?? thread.cwd;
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
  const groups = new Map<string, { cwd: string; label: string; data: Thread[] }>();
  for (const thread of threads) {
    const { cwd, projectName } = threadPresentation(thread, sidebar);
    const group = groups.get(cwd) ?? { cwd, label: projectName, data: [] };
    group.data.push(thread);
    groups.set(cwd, group);
  }
  return [...groups.values()].map(group => ({ ...group,
    data: orderSidebarThreads(group.data, sidebar),
  })).sort((left, right) => Number(Boolean(sidebar.pinnedProjects?.includes(right.cwd)))
    - Number(Boolean(sidebar.pinnedProjects?.includes(left.cwd))));
}
