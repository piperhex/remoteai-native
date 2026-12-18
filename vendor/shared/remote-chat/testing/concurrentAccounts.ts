import type { GuiAccountsClient } from '../guiAccounts';
import type { ReadUsage } from '../usage';

export const accountThreads = ['alex', 'robin', 'backup', 'legacy'];

export const concurrentAccounts: GuiAccountsClient = {
  read: async () => ({
    running: true, selection: { kind: 'account', id: 'alex' },
    choices: [
      ...['alex', 'robin', 'disabled', 'expired', 'claude'].map(id => ({
        kind: 'account' as const, id, name: id + '@example.com', available: id !== 'expired',
        plan: id === 'alex' ? 'pro' : 'free', detail: id === 'alex' ? 'pro' : 'free',
        accountSource: id === 'claude' ? 'claudeCode' : 'codex',
      })),
      { kind: 'provider', id: 'backup', name: 'Team API', detail: 'team-chat', available: true },
      { kind: 'provider', id: 'other', name: 'Other API', detail: 'other-chat', available: true },
      { kind: 'aggregate', id: 'group', name: 'Pool', detail: 'group', available: true },
    ],
  }),
  select: async selection => selection,
  subscribe: () => () => {},
};

export const readAccountUsage: ReadUsage = async threadId => {
  const second = threadId === 'robin';
  const backup = threadId === 'backup';
  return {
    totalTokens: second ? 34000 : 125000, estimatedCostUsd: second ? 1.8 : 4.5,
    primaryRemainingPercent: backup ? null : second ? 42 : 74,
    providerEstimatedCost: backup ? { amountUsd: 4.5, aggregated: false } : null,
    estimatedQuota: backup ? undefined : second ? { remainingUsd: 8.4, capacityUsd: 20 }
      : { remainingUsd: 1503.35, capacityUsd: 2031.55 },
    accountCredits: backup ? undefined : { hasCredits: true, unlimited: false, balance: second ? '78' : '123' },
    concurrent: !threadId || threadId === 'legacy' ? undefined : {
      selection: { kind: backup ? 'provider' : 'account', id: threadId },
      disabledAccountIds: ['disabled'], fallbackProviderId: 'backup',
    },
  };
};
