/** Missing source identifies accounts created before source-aware account management. */
export type OfficialAccountSource = 'codex' | 'claudeCode' | 'antigravity';

export interface AccountSource {
  accountSource?: string;
}

export function accountSource(account: AccountSource): string {
  return account.accountSource || 'codex';
}

export function accountSourceLabel(account: AccountSource): string {
  const source = accountSource(account);
  if (source === 'codex') return 'Codex';
  if (source === 'claudeCode') return 'Claude Code';
  if (source === 'antigravity') return 'Antigravity';
  return source;
}

export function isCodexAccount(account: AccountSource): boolean {
  return accountSource(account) === 'codex';
}

/** Managed OAuth accounts are routed by their provider ID, independently of the local gateway preset. */
export function isAntigravityAccountId(id: string): boolean {
  return /^antigravity_[a-f\d]{32}$/i.test(id);
}
