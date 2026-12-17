import { isCodexAccount } from '../accounts/source';

export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';
export type ChatGptBinding = 'pending' | 'linked';

export interface TotpDraft {
  issuer: string;
  accountName: string;
  secret: string;
  algorithm: TotpAlgorithm;
  digits: 6 | 8;
  period: number;
  /** Only the explicit preset requests a link. Custom names and QR issuers are never consent. */
  chatGptBinding?: ChatGptBinding;
}

export interface TotpEntry extends TotpDraft {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export const CHATGPT_ISSUER = 'ChatGPT';
export const ACCOUNT_TOTP = { algorithm: 'SHA1', digits: 6, period: 30 } as const;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 320;
const ACCOUNT_SECRET = /^[A-Z2-7]{1,512}$/;

export function accountEmail(value: string) {
  return value.trim().toLowerCase();
}

export function validAccountEmail(value: string) {
  return typeof value === 'string' && value.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(value.trim());
}

function hasAccountSettings(draft: TotpDraft) {
  return draft.algorithm === ACCOUNT_TOTP.algorithm && draft.digits === ACCOUNT_TOTP.digits
    && draft.period === ACCOUNT_TOTP.period;
}

export function withAccountPreset(draft: TotpDraft, enabled: boolean): TotpDraft {
  const { chatGptBinding: _binding, ...custom } = draft;
  return enabled ? { ...custom, issuer: CHATGPT_ISSUER, chatGptBinding: 'pending' } : custom;
}

/** A pasted URI may supply a missing email, but must not silently replace the selected account. */
export function resolveTotpDraft(draft: TotpDraft, imported?: TotpDraft) {
  const values = imported ?? draft;
  if (!draft.chatGptBinding) return values;
  const accountName = draft.accountName.trim() || imported?.accountName.trim() || '';
  if (!validAccountEmail(accountName)) return 'client.totpBinding.invalidEmail' as const;
  if (imported && validAccountEmail(imported.accountName)
    && accountEmail(imported.accountName) !== accountEmail(accountName)) {
    return 'client.totpBinding.mismatch' as const;
  }
  if (!hasAccountSettings(values)) return 'client.totpBinding.unsupported' as const;
  if (!ACCOUNT_SECRET.test(values.secret)) return 'client.settings.invalid2faKeyFormat' as const;
  return withAccountPreset({ ...values, accountName }, true);
}

export interface TotpAccount {
  id: string;
  email: string;
  accountSource?: string;
  metadataEditable?: boolean;
  agentIdentity?: boolean;
  privateDetails?: { totpSecret?: string };
}

export type BindingBadge = 'pending' | 'bound' | 'occupied' | 'ambiguous' | 'readOnly';
export interface BindingMatch {
  entry: TotpEntry;
  account: TotpAccount;
}

export function isAccountKey(entry: TotpEntry) {
  return (entry?.chatGptBinding === 'pending' || entry?.chatGptBinding === 'linked')
    && entry.issuer === CHATGPT_ISSUER && validAccountEmail(entry.accountName)
    && hasAccountSettings(entry) && typeof entry.secret === 'string' && ACCOUNT_SECRET.test(entry.secret);
}

export function matchingAccount(entry: TotpEntry, account: TotpAccount) {
  return isCodexAccount(account) && !account.agentIdentity && typeof account.email === 'string'
    && accountEmail(account.email) === accountEmail(entry.accountName);
}

export function accountKeyStatus(entry: TotpEntry, account: TotpAccount): BindingBadge {
  const value = account.privateDetails?.totpSecret;
  if (value != null && typeof value !== 'string') return 'occupied';
  const current = value?.trim();
  if (current) {
    return current.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '') === entry.secret
      ? 'bound' : 'occupied';
  }
  return account.metadataEditable === false ? 'readOnly' : 'pending';
}

/** A workspace email can represent several accounts. Never choose the first match arbitrarily. */
export function planAccountLinks(entries: TotpEntry[], accounts: TotpAccount[]) {
  const keys = entries.filter(isAccountKey);
  const badges = new Map<string, BindingBadge>();
  const boundAccountIds = new Set<string>();
  const prompts: BindingMatch[] = [];
  for (const entry of keys) {
    const matches = accounts.filter(account => matchingAccount(entry, account));
    const account = matches[0];
    const pending = entry.chatGptBinding === 'pending';
    if (matches.length > 1) {
      badges.set(entry.id, 'ambiguous');
      continue;
    }
    if (!account) {
      if (pending) badges.set(entry.id, 'pending');
      continue;
    }
    const status = accountKeyStatus(entry, account);
    if (status === 'bound') boundAccountIds.add(account.id);
    if (status !== 'pending' || pending) badges.set(entry.id, status);
    if (status !== 'pending' || !pending) continue;
    const duplicates = keys.some(other => other.id !== entry.id && other.chatGptBinding === 'pending'
      && accountEmail(other.accountName) === accountEmail(entry.accountName));
    if (duplicates) badges.set(entry.id, 'ambiguous');
    else prompts.push({ entry, account });
  }
  return { badges, boundAccountIds, prompts };
}
