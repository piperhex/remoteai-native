import { historyKey } from './archive';
import { quoteMessage, type LoungeReply } from './reply';
import type { LoungeMessage } from './types';
import { conversationRemovalKey, messageRemovalKey } from './historyRemovals';

interface UnreadDirectMessage {
  reference: LoungeReply;
  sentAt: string;
  time: number;
}

export type UnreadDirectNotification = UnreadDirectMessage & { key: string };

/** Keeps one small preview per live unread message, independent of the bounded live transcript. */
export class UnreadDirectMessages {
  private messages = new Map<string, UnreadDirectMessage>();
  private sorted?: UnreadDirectNotification[];

  add(message: LoungeMessage) {
    const key = historyKey(message);
    if (this.messages.has(key)) return;
    this.messages.set(key, {
      reference: quoteMessage(message), sentAt: message.sentAt, time: Date.parse(message.sentAt),
    });
    this.sorted = undefined;
  }

  clear() { this.messages.clear(); this.sorted = undefined; }

  private remove(key: string) {
    const removed = this.messages.delete(key);
    if (removed) this.sorted = undefined;
    return removed;
  }

  read(message: LoungeMessage) { this.remove(historyKey(message)); }

  removeHistory(entries: Record<string, number>) {
    const removed = this.notifications().filter(entry => entries[messageRemovalKey(entry.key)]
      || entry.time <= (entries[conversationRemovalKey(entry.reference.senderId)] ?? 0));
    for (const entry of removed) this.remove(entry.key);
    return removed;
  }

  readConversation(peer: string, through = Infinity) {
    if (!peer) return false;
    let changed = false;
    for (const [key, entry] of this.messages) {
      if (entry.reference.senderId === peer && entry.time <= through) {
        changed = this.remove(key) || changed;
      }
    }
    return changed;
  }

  discardPeers(blocked?: string[], muted?: string[]) {
    const excluded = new Set([...(blocked ?? []), ...(muted ?? [])]);
    if (!excluded.size) return;
    for (const [key, entry] of this.messages) {
      if (excluded.has(entry.reference.senderId)) this.remove(key);
    }
  }

  notifications(): readonly UnreadDirectNotification[] {
    return this.sorted ??= Array.from(this.messages, ([key, entry]) => ({ key, ...entry })).reverse()
      .sort((first, second) => second.time - first.time);
  }
}
