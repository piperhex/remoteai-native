import { useEffect, useMemo, useRef, useState } from 'react';
import { accountKeyStatus, matchingAccount, planAccountLinks, withAccountPreset } from './accountBinding';
import type { BindingMatch, TotpAccount, TotpDraft, TotpEntry } from './accountBinding';

interface AccountDetails extends TotpAccount {
  note: string;
  expiresAt: string;
  privateDetails?: { alias?: string; password: string; phoneNumber: string; totpSecret: string };
}

interface BindingOptions {
  accounts: TotpAccount[];
  entries: TotpEntry[];
  scope: string;
  refresh: (id: string) => Promise<AccountDetails | null>;
  save: (id: string, details: ReturnType<typeof linkedDetails>) => Promise<boolean>;
  updateEntry: (id: string, draft: TotpDraft) => void;
  onLinked?: () => void;
}

export interface BindingPrompt {
  key: string;
  email: string;
  busy: boolean;
  failed: boolean;
  confirm: () => Promise<void>;
  keepSeparate: () => void;
}

export function linkedDetails(account: AccountDetails, secret: string) {
  return {
    note: account.note,
    expiresAt: account.expiresAt,
    privateDetails: { password: '', phoneNumber: '', ...account.privateDetails, totpSecret: secret },
  };
}

function sameEntry(previous: TotpEntry, entries: TotpEntry[]) {
  const current = entries.find(item => item.id === previous.id);
  return current !== undefined && current.updatedAt === previous.updatedAt && current.chatGptBinding === 'pending'
    && current.secret === previous.secret && current.accountName === previous.accountName;
}

/** Re-read on confirmation. A summary or a previously opened prompt may no longer be current. */
export async function linkAccountKey(match: BindingMatch, options: BindingOptions, isCurrent: () => boolean) {
  const { entry, account } = match;
  const fresh = await options.refresh(account.id);
  if (!fresh || fresh.id !== account.id || !matchingAccount(entry, fresh) || !isCurrent()) return false;
  const status = accountKeyStatus(entry, fresh);
  if (status === 'bound') return true;
  if (status !== 'pending' || typeof fresh.note !== 'string' || typeof fresh.expiresAt !== 'string') return false;
  return options.save(fresh.id, linkedDetails(fresh, entry.secret));
}

/** Keep account discovery independent of the current page, including login, import and cloud refresh. */
export function useAccountBinding(options: BindingOptions) {
  const { accounts, entries, scope } = options;
  const plan = useMemo(() => planAccountLinks(entries, accounts), [entries, accounts]);
  const match = plan.prompts[0];
  const [saving, setSaving] = useState(false);
  const [errorFor, setErrorFor] = useState('');
  const busy = useRef(false);
  const latest = useRef(options);
  const mounted = useRef(true);
  latest.current = options;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const isCurrent = () => mounted.current && latest.current.scope === scope
    && sameEntry(match.entry, latest.current.entries);
  const stillPending = () => {
    if (!isCurrent()) return false;
    const current = planAccountLinks(latest.current.entries, latest.current.accounts);
    return current.prompts.some(item => item.entry.id === match.entry.id && item.account.id === match.account.id);
  };
  const key = match && JSON.stringify([scope, match.account.id, match.entry.id, match.entry.updatedAt]);

  const keepSeparate = () => {
    if (busy.current || !stillPending()) return;
    latest.current.updateEntry(match.entry.id, withAccountPreset(match.entry, false));
    setErrorFor('');
  };

  const confirm = async () => {
    if (busy.current || !stillPending()) return;
    busy.current = true;
    setSaving(true);
    setErrorFor('');
    try {
      const saved = await linkAccountKey(match, latest.current, stillPending);
      if (!isCurrent()) return;
      if (!saved) return setErrorFor(key);
      latest.current.updateEntry(match.entry.id, { ...match.entry, chatGptBinding: 'linked' });
      latest.current.onLinked?.();
    } catch {
      if (isCurrent()) setErrorFor(key);
    } finally {
      busy.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const prompt: BindingPrompt | null = match ? {
    key,
    email: match.account.email,
    busy: saving,
    failed: errorFor === key,
    confirm,
    keepSeparate,
  } : null;
  return { prompt, badges: plan.badges, boundAccountIds: plan.boundAccountIds };
}
