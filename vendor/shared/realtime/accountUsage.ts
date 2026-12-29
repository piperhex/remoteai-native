interface Usage { fetchedAt?: string | null; plan?: string | null }
interface Account { id: string; plan: string; usage: Usage }

/** Updates can arrive before the account list. Hold usage only for this authenticated connection. */
export class AccountUsageUpdates {
  private readonly latest = new Map<string, Usage>();

  receive(data: unknown) {
    if (!data || typeof data !== 'object' || !('accounts' in data) || !Array.isArray(data.accounts)) return;
    for (const account of data.accounts) {
      const usage = account?.usage;
      if (!account?.id || typeof account.id !== 'string' || !usage || typeof usage !== 'object') continue;
      const prior = this.latest.get(account.id);
      if (!prior || isUsageNewer(usage, prior)) this.latest.set(account.id, usage);
    }
  }

  apply<T extends Account>(accounts: readonly T[]): T[] {
    return accounts.map(account => {
      const usage = this.latest.get(account.id);
      if (!usage || !isUsageNewer(usage, account.usage)) return account;
      return { ...account, plan: usage.plan ?? account.plan, usage };
    });
  }
}

export function isUsageNewer(incoming: Usage, current: Usage) {
  return (Date.parse(incoming.fetchedAt ?? '') || 0) > (Date.parse(current.fetchedAt ?? '') || 0);
}
