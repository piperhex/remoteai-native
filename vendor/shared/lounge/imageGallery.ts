import { historyKey, historyPosition, type HistoryCursor } from './archive';
import type { LoungeController } from './controller';
import type { LoungeMessage } from './types';

/** An attachment ID or inline index identifies the occurrence even when two originals are identical. */
export interface LoungeImageSelection { message: LoungeMessage; slot: string | number; uri: string }
export type PreviewLoungeImage = (selection: LoungeImageSelection) => void;
type Direction = 'previous' | 'next';
interface Search {
  controller: LoungeController;
  current: LoungeImageSelection;
  direction: Direction;
  signal: AbortSignal;
  missing: Set<string>;
}

function slots(message: LoungeMessage, { current, direction }: Search) {
  // Both message renderers place transferred images before legacy inline images.
  const files = message.attachments?.filter(file => file.kind === 'image').map(file => file.id) ?? [];
  const ordered = [...files, ...message.images.keys()];
  if (direction === 'previous') ordered.reverse();
  if (historyKey(message) !== historyKey(current.message)) return ordered;
  return ordered.slice(ordered.indexOf(current.slot) + 1);
}

async function findImage(messages: readonly LoungeMessage[], search: Search) {
  const { controller, current, signal, missing } = search;
  for (const message of messages) {
    if (signal.aborted) return;
    if ((message.conversation ?? '') !== (current.message.conversation ?? '')) continue;
    if (!controller.retainsHistory(message)) continue;
    for (const slot of slots(message, search)) {
      if (signal.aborted) return;
      if (typeof slot === 'number') return { message, slot, uri: message.images[slot] };
      missing.add(slot);
      const uri = await controller.attachments.storedImage(slot)?.catch(() => undefined);
      if (signal.aborted) return;
      if (!uri) continue;
      missing.delete(slot);
      return { message, slot, uri };
    }
  }
}

/** Only hold one archive page at a time, independently of the virtualized history list and its scroll position. */
async function findArchivedImage(cursor: HistoryCursor, search: Search, seen: Set<string>) {
  const { controller, current, direction, signal } = search;
  const conversation = current.message.conversation ?? '';
  const older = direction === 'previous';
  while (!signal.aborted) {
    const range = older ? { before: cursor } : { after: cursor };
    const page = await controller.searchHistory({ query: '', conversation, ...range }, { committedOnly: true });
    const messages = page.messages.filter(message => !seen.has(historyKey(message)));
    const image = await findImage(older ? messages : messages.reverse(), search);
    if (image || !page.next || (cursor.time === page.next.time && cursor.key === page.next.key)) return image;
    cursor = page.next;
  }
}

export async function adjacentLoungeImage(search: Search) {
  const { controller, current, direction } = search;
  const conversation = current.message.conversation ?? '';
  const messages = controller.snapshot().messages.filter(message => (message.conversation ?? '') === conversation);
  const key = historyKey(current.message);
  const index = messages.findIndex(message => historyKey(message) === key);
  const older = direction === 'previous';
  const live = older ? messages.slice(0, index + 1).reverse() : messages.slice(index);
  const candidates = index < 0 ? [current.message] : live;
  const image = await findImage(candidates, search);
  if (image || (!older && index >= 0)) return image;
  // Equal timestamps retain arrival order in chat, whereas the archive breaks ties by message key.
  const seen = index < 0 ? new Set([key]) : new Set(messages.map(historyKey));
  const boundary = historyPosition(candidates[candidates.length - 1]);
  const archived = await findArchivedImage(boundary, search, seen);
  if (archived || older) return archived;
  // A new message can already be visible while its archive write is still pending.
  return findImage(messages.filter(message => Date.parse(message.sentAt) > boundary.time), search);
}
