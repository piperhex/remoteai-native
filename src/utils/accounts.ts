import { isUsageNewer } from '../../vendor/shared/realtime/accountUsage';
import type { AccountSummary } from '../types';

export function mergeServerAccounts(
  currentAccounts: readonly AccountSummary[],
  serverAccounts: readonly AccountSummary[],
): AccountSummary[] {
  const currentById = new Map(currentAccounts.map((account) => [account.id, account]));
  return serverAccounts.map((serverAccount) => {
    const current = currentById.get(serverAccount.id);
    if (!current || isUsageNewer(serverAccount.usage, current.usage)) return serverAccount;
    return { ...serverAccount, usage: current.usage, plan: current.usage.plan ?? serverAccount.plan };
  });
}

export function mergeRefreshedUsage(
  currentAccounts: readonly AccountSummary[],
  refreshedAccounts: readonly AccountSummary[],
): AccountSummary[] {
  const refreshedById = new Map(refreshedAccounts.map((account) => [account.id, account]));
  return currentAccounts.map((current) => {
    const refreshed = refreshedById.get(current.id);
    return refreshed && !isUsageNewer(current.usage, refreshed.usage)
      ? { ...current, plan: refreshed.plan, usage: refreshed.usage }
      : current;
  });
}
