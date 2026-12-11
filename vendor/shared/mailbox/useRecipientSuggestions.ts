import { useEffect, useMemo, useState } from 'react';
import type { MailboxClient, MailRecipient } from './client';
import { recipientInput } from './recipientInput';

export type RecipientSearch = MailboxClient['searchRecipients'];
const suggestionLimit = 5;

export function useRecipientSuggestions(value: string, search?: RecipientSearch) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(value.length);
  const [result, setResult] = useState<{ search: RecipientSearch; query: string; rows: MailRecipient[] }>();
  const { query, selected, replace } = useMemo(() => recipientInput(value, cursor), [value, cursor]);
  useEffect(() => {
    if (!search || !open) return;
    let active = true;
    const timer = setTimeout(() => {
      void search(query).then(rows => {
        if (active) setResult({ search, query, rows });
      }).catch(() => { if (active) setResult(undefined); });
    }, query ? 150 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [query, search, open]);
  const close = () => { setOpen(false); setResult(undefined); };
  const rows = open && result && result.search === search && result.query === query
    ? result.rows.filter(row => !selected.has(row.email.toLowerCase())).slice(0, suggestionLimit) : [];
  return { rows, replace, setCursor, show: () => setOpen(true), close };
}
