import type { MailPageAnchor } from './cache';
import { locateMail, type LocatedMailSummary, type MailPage } from './client';
import { uidCursor } from './incremental';
import type { ListPage, PageStart } from './history';

interface FolderRequest {
  accountId: string; folderId: string; start?: PageStart; rows: LocatedMailSummary[];
  read: (cursor: string) => Promise<MailPage>;
  current: () => boolean;
  retainedNext: (head: MailPageAnchor, total?: number) => string | undefined;
}

export class FolderPages {
  private cursors = new Set<string>();
  head?: MailPageAnchor;

  async load(request: FolderRequest): Promise<ListPage | undefined> {
    const { start, accountId, folderId } = request;
    const before = start?.before ?? '';
    const page = await request.read(before);
    if (!request.current()) return;
    const cursors = start && !start.seek ? new Set(this.cursors) : new Set<string>();
    cursors.add(before);
    if (page.next && cursors.has(page.next)) throw Error('client.mail.changed');

    const messages = start ? request.rows.slice(0, start.offset) : [];
    const ids = new Set(messages.map(row => row.id));
    for (const item of page.messages) {
      if (!ids.has(item.id)) messages.push(locateMail(item, accountId, folderId));
      ids.add(item.id);
    }
    const next = page.next || '';
    let retainedNext: string | undefined;
    if (!before) {
      this.head = { ids: page.messages.map(row => row.id), end: next };
      if (!start) retainedNext = request.retainedNext(this.head, page.total);
    }
    this.cursors = cursors;
    return {
      messages, next, retainedNext, total: page.total ?? null, partialAccountIds: [],
      canSeek: uidCursor(next, messages.at(-1)),
    };
  }
}
