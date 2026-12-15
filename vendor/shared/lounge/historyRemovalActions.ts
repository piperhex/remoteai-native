import { historyKey, type HistoryCursor, type HistoryQuery } from './archive';
import { conversationRemovalKey, messageRemovalKey, type LoungeHistoryRemovals } from './historyRemovals';
import type { LoungeMessage } from './types';

interface HistoryRemovalHost {
  removals: LoungeHistoryRemovals;
  search: (query: HistoryQuery) => Promise<{ messages: LoungeMessage[] }>;
  find: (key: string) => Promise<LoungeMessage | undefined>;
  failedGroupPositions?: () => HistoryCursor[];
}

export async function clearConversationHistory(host: HistoryRemovalHost, conversation: string) {
  const requestedAt = Date.now();
  const { messages } = await host.search({ query: '', conversation, limit: 1 });
  const failed = conversation ? [] : host.failedGroupPositions?.() ?? [];
  const through = Math.max(requestedAt, host.removals.cutoff(conversation) + 1,
    ...failed.map(row => row.time), ...messages.map(message => Date.parse(message.sentAt)));
  if (failed.length) return host.removals.clearGroup(through, failed.map(row => row.key));
  await host.removals.apply({ [conversationRemovalKey(conversation)]: through });
}

export async function deleteHistoryMessages(host: HistoryRemovalHost, options: { conversation: string; keys: string[] }) {
  const entries: Record<string, number> = {};
  const deletedAt = Date.now();
  for (const key of new Set(options.keys)) {
    const message = await host.find(key);
    if (message && (message.conversation ?? '') === options.conversation) {
      entries[messageRemovalKey(historyKey(message))] = deletedAt;
    }
  }
  await host.removals.apply(entries);
}
