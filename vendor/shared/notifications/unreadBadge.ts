import type { LoungeSnapshot } from '../lounge/types';
import { unreadConversationCount } from '../remote-chat/sidebar';

export type ReportChatUnread = (deviceId: string, count?: number) => void;

/** Count conversations, including receipts outside the currently loaded sidebar page. */
export const chatUnreadCount = unreadConversationCount;

export function directUnreadCount(state: Pick<LoungeSnapshot,
  'unreadByConversation' | 'mutedConversations' | 'blocked'>): number {
  const ignored = new Set(['', ...(state.mutedConversations ?? []), ...state.blocked]);
  return Object.entries(state.unreadByConversation).reduce((total, [peer, count]) =>
    total + (ignored.has(peer) ? 0 : Math.max(0, count)), 0);
}

/** Each account owns a store; each retained computer replaces its own contribution. */
export class ChatUnreadCounts {
  private counts = new Map<string, number>();
  private listeners = new Set<() => void>();
  snapshot = () => [...this.counts.values()].reduce((total, count) => total + count, 0);
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  report: ReportChatUnread = (deviceId, count) => {
    if (!deviceId || this.counts.get(deviceId) === count) return;
    if (count === undefined) this.counts.delete(deviceId);
    else this.counts.set(deviceId, count);
    this.listeners.forEach(listener => listener());
  };
}
