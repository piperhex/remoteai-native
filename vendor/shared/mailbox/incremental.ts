import type { LocatedMailSummary, MailPage, MailSummary } from './client';

const MAX_KNOWN_ROWS = 120;
const UID = /^([1-9]\d{0,9})\.([1-9]\d{0,9})$/;

export function newerThanCachedTail(last?: MailSummary, tail?: MailSummary) {
  if (!last?.source || last.source !== tail?.source) return false;
  const current = UID.exec(last.id), previous = UID.exec(tail.id);
  return current && previous && current[1] === previous[1] && Number(current[2]) > Number(previous[2]);
}

export function knownPage(rows: LocatedMailSummary[], account: string, folder: string, before: string) {
  const matches = (row: LocatedMailSummary) => row.accountId === account && row.folderId === folder;
  const start = before ? rows.findIndex(row => matches(row) && row.id === before) + 1 : 0;
  const known: LocatedMailSummary[] = [];
  for (let i = start; i < rows.length && known.length < MAX_KNOWN_ROWS; i++) {
    if (matches(rows[i])) known.push(rows[i]);
  }
  return known;
}

export function knownQuery(rows: MailSummary[]) {
  const source = rows[0]?.source;
  if (!source || !/^[0-9a-f]{32}$/.test(source)) return '';
  const validity = UID.exec(rows[0]?.id ?? '')?.[1];
  if (!validity) return '';
  const uids = rows.filter(row => row.source === source).map(row => UID.exec(row.id))
    .filter(match => match?.[1] === validity).map(match => match![2]);
  return '&source=' + source + '&known=' + validity + '.' + uids.join(',');
}

type MailReference = Pick<MailSummary, 'id' | 'unread'>;
export type IncrementalPage = Omit<MailPage, 'messages'> & { source?: string; messages: (MailSummary | MailReference)[] };

export function expandPage(page: IncrementalPage, known: MailSummary[]): MailPage {
  const cached = new Map(known.map(row => [row.id, row]));
  const messages = page.messages.map(row => {
    if ('subject' in row) return page.source ? { ...row, source: page.source } : row;
    const previous = cached.get(row.id);
    if (!previous || previous.source !== page.source || typeof row.unread !== 'boolean') throw Error('client.mail.changed');
    return previous.unread === row.unread ? previous : { ...previous, unread: row.unread };
  });
  return { ...page, messages };
}
