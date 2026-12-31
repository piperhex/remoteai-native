import { useEffect, useMemo, useState } from 'react';
import type { MessageKey } from '../localization/messages';
import { INBOX_PAGE_SIZE, inboxHeader } from './inboxStore';
import { failure, type InboxFields, type InboxStatus, type WebhookApi } from './protocol';

interface Matches {
  term: string;
  ids?: Set<string>;
  issue?: MessageKey;
}

function useMatches(client: WebhookApi, term: string, messages: InboxStatus[]) {
  const [result, setResult] = useState<Matches>();
  useEffect(() => {
    if (!term) {
      setResult(undefined);
      return;
    }
    let current = true;
    const timer = window.setTimeout(() => {
      void client.search(term).then(ids => {
        if (current) setResult({ term, ids: new Set(ids) });
      }).catch(error => { if (current) setResult({ term, issue: failure(error) }); });
    }, 200);
    return () => { current = false; window.clearTimeout(timer); };
  }, [client, messages, term]);
  return term && result?.term === term ? result : undefined;
}

interface PageData {
  key: string;
  fields?: InboxFields[];
  issue?: MessageKey;
}

function usePageHeaders(client: WebhookApi, page: InboxStatus[]) {
  const [data, setData] = useState<PageData>();
  const key = page.map(item => item.id).join(',');
  const fields = data?.key === key ? data.fields : undefined;
  useEffect(() => {
    if (!page.length || fields) return;
    let current = true;
    void client.headers(page.map(item => item.id)).then(items => {
      if (current) setData({ key, fields: items });
    }).catch(error => { if (current) setData({ key, issue: failure(error) }); });
    return () => { current = false; };
  }, [client, page, key, fields]);
  const items = useMemo(() => fields?.map((header, index) => inboxHeader(header, page[index])) ?? [], [fields, page]);
  return { items, loading: !!page.length && !fields, issue: data?.key === key ? data.issue : undefined };
}

export function useInboxPage(client: WebhookApi, messages: InboxStatus[]) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [index, setIndex] = useState(0);
  const term = query.trim();
  const matches = useMatches(client, term, messages);
  const filtered = useMemo(() => messages.filter(item =>
    (filter === 'all' || (filter === 'handled') === item.handled) && (!term || matches?.ids?.has(item.id))),
  [messages, term, matches, filter]);
  const count = Math.ceil(filtered.length / INBOX_PAGE_SIZE);
  const page = Math.min(index, Math.max(0, count - 1));
  // Persist a clamped page after deletions so a new arrival cannot switch the user back.
  useEffect(() => { if (page !== index) setIndex(page); }, [index, page]);
  const slice = useMemo(() => filtered.slice(page * INBOX_PAGE_SIZE, (page + 1) * INBOX_PAGE_SIZE), [filtered, page]);
  const headers = usePageHeaders(client, slice);
  return {
    page, count, query, filter, rows: headers.items, total: filtered.length, goTo: setIndex,
    loading: (!!term && !matches) || headers.loading, issue: matches?.issue ?? headers.issue,
    search: (value: string) => { setQuery(value); setIndex(0); },
    show: (value: string) => { setFilter(value); setIndex(0); },
  };
}
