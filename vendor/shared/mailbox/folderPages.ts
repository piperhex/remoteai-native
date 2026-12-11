import { MAX_CACHED_MAIL_ROWS, type MailPageAnchor } from './cache';
import { locateMail, type LocatedMailSummary, type MailPage } from './client';
import { newerThanCachedTail } from './incremental';

interface FolderRequest {
  accountId: string; folderId: string; before: string; rows: LocatedMailSummary[];
  target: number; tail?: LocatedMailSummary;
  read: (cursor: string) => Promise<MailPage>;
  current: () => boolean;
  visible: () => boolean;
  retained: (head: MailPageAnchor, total?: number) =>
    { messages: LocatedMailSummary[]; next: string; total: number } | undefined;
}

export class FolderPages {
  private cursors = new Set<string>();
  head?: MailPageAnchor;

  async load(request: FolderRequest) {
    const { before, target, accountId, folderId } = request;
    const messages = before ? [...request.rows] : [];
    const ids = new Set(messages.map(row => row.id));
    const cursors = before ? new Set(this.cursors) : new Set<string>();
    let next = before, total: number | null = null;
    let needsMore = false;
    do {
      const page = await request.read(next);
      if (!request.current()) return;
      cursors.add(next);
      if (page.next && cursors.has(page.next)) throw Error('client.mail.changed');
      for (const item of page.messages) {
        if (!ids.has(item.id)) messages.push(locateMail(item, accountId, folderId));
        ids.add(item.id);
      }
      if (!next) {
        this.head = { ids: page.messages.map(row => row.id), end: page.next || '' };
        const tail = target && request.visible() && request.retained(this.head, page.total);
        if (tail) {
          messages.push(...tail.messages);
          next = tail.next;
          total = tail.total;
          break;
        }
      }
      next = page.next || '';
      total = page.total ?? null;
      needsMore = !!next && (messages.length < target || (messages.length < MAX_CACHED_MAIL_ROWS &&
        !!newerThanCachedTail(messages[messages.length - 1], request.tail)));
    } while (request.visible() && needsMore);
    this.cursors = cursors;
    return { messages, next, total, historyDeferred: needsMore };
  }
}
