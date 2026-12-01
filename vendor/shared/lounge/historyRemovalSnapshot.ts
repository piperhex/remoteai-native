import { historyKey } from './archive';
import { removalTarget } from './historyRemovals';
import type { LoungeMessage, LoungeSnapshot } from './types';
import type { UnreadDirectNotification } from './unreadDirectMessages';

export function historyRemovalSnapshot(options: {
  state: LoungeSnapshot; recent: LoungeMessage[]; accepts: (message: LoungeMessage) => boolean;
  entries: Record<string, number>;
  removedUnread?: readonly UnreadDirectNotification[];
}) {
  const { state, accepts, entries } = options;
  const all = [...new Map([...options.recent, ...state.messages].map(message => [historyKey(message), message])).values()];
  const removed = all.filter(message => !accepts(message));
  const recent = options.recent.filter(accepts), messages = state.messages.filter(accepts);
  const unreadByConversation = { ...state.unreadByConversation };
  const unread = (message: LoungeMessage) => message.sender.id !== state.user?.id && message.delivery?.status !== 'read';
  for (const message of removed.filter(unread)) {
    const conversation = message.conversation ?? '';
    unreadByConversation[conversation] = Math.max(0, (unreadByConversation[conversation] ?? 0) - 1);
  }
  const known = new Set(all.map(historyKey));
  for (const entry of options.removedUnread ?? []) {
    if (known.has(entry.key)) continue;
    const peer = entry.reference.senderId;
    unreadByConversation[peer] = Math.max(0, (unreadByConversation[peer] ?? 0) - 1);
  }
  for (const key of Object.keys(entries)) {
    const target = removalTarget(key);
    if ('conversation' in target) {
      const retained = all.filter(message => accepts(message) && unread(message)
        && (message.conversation ?? '') === target.conversation).length;
      unreadByConversation[target.conversation] = Math.min(unreadByConversation[target.conversation] ?? 0, retained);
    }
  }
  return { recent, removed, change: { messages, unreadByConversation,
    historyRevision: state.historyRevision + 1, historyDeletionRevision: (state.historyDeletionRevision ?? 0) + 1 } };
}
