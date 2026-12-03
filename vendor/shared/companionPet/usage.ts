import type { UsageSummary } from '../remote-chat/usage';

export const PET_USAGE_READ = 'companionPetUsage';
export const PET_USAGE_REFRESH = 'companionPetUsageRefresh';

export interface PetQuotaWindow {
  remaining: number | null;
  resetsAt: number | null;
  minutes: number | null;
}

export interface PetUsageAverage {
  primary: number;
  secondary: number;
  total: number;
  stale: boolean;
}

export interface PetBalanceAmount { amount: number; unit: string }
export type PetBalanceState = 'available' | 'unlimited' | 'unconfigured' | 'unavailable' | 'failed';

export type PetUsageSnapshot =
  | { kind: 'quota'; primary: PetQuotaWindow; secondary: PetQuotaWindow; credits: number | null;
      average?: PetUsageAverage; provider?: string }
  | { kind: 'provider'; name: string; model: string; balance: PetBalanceAmount[]; balanceState: PetBalanceState;
      apiUnlimited?: boolean; todayTokens: number | null; totalTokens: number | null }
  | { kind: 'concurrent'; accounts: number; tokens: number | null; cost: number | null }
  | { kind: 'basic'; remaining: number | null; aggregated: boolean; tokens: number; cost: number }
  | { kind: 'unavailable' };

export interface PetUsageSource {
  read: () => Promise<PetUsageSnapshot>;
  refresh: () => Promise<PetUsageSnapshot>;
  subscribe?: (listener: () => void) => () => void;
}

export const UNKNOWN_QUOTA: PetQuotaWindow = { remaining: null, resetsAt: null, minutes: null };
export const UNAVAILABLE_PET_USAGE: PetUsageSnapshot = { kind: 'unavailable' };

export function finiteUsage(value: unknown, maximum = Infinity): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= maximum ? value : null;
}

export function quotaWindow(window?: { remainingPercent?: number; resetsAt?: number | null;
  windowMinutes?: number | null } | null): PetQuotaWindow {
  return window ? { remaining: finiteUsage(window.remainingPercent, 100),
    resetsAt: finiteUsage(window.resetsAt), minutes: finiteUsage(window.windowMinutes) } : UNKNOWN_QUOTA;
}

export function basicPetUsage(usage: UsageSummary): PetUsageSnapshot {
  return { kind: 'basic', remaining: finiteUsage(usage.primaryRemainingPercent),
    aggregated: usage.primaryRemainingAggregated, tokens: usage.totalTokens, cost: usage.estimatedCostUsd };
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const name = (value: unknown) => typeof value === 'string' ? value.slice(0, 200) : '';
const count = (value: unknown) => Math.floor(finiteUsage(value) ?? 0);

function decodeWindow(value: unknown): PetQuotaWindow {
  const source = record(value);
  return { remaining: finiteUsage(source.remaining, 100), resetsAt: finiteUsage(source.resetsAt),
    minutes: finiteUsage(source.minutes) };
}

function decodeQuota(data: Record<string, unknown>): PetUsageSnapshot {
  const average = data.average ? record(data.average) : null;
  return { kind: 'quota', primary: decodeWindow(data.primary), secondary: decodeWindow(data.secondary),
    credits: finiteUsage(data.credits), provider: name(data.provider) || undefined,
    ...(average && { average: { primary: count(average.primary), secondary: count(average.secondary),
      total: count(average.total), stale: average.stale === true } }) };
}

function decodeProvider(data: Record<string, unknown>): PetUsageSnapshot {
  const balance = Array.isArray(data.balance) ? data.balance.flatMap(item => {
    const entry = record(item);
    const amount = typeof entry.amount === 'number' && Number.isFinite(entry.amount) ? entry.amount : null;
    return amount === null ? [] : [{ amount, unit: name(entry.unit) }];
  }).slice(0, 20) : [];
  const states = ['available', 'unlimited', 'unconfigured', 'unavailable', 'failed'] as const;
  const balanceState = states.find(state => state === data.balanceState) ?? 'unavailable';
  return { kind: 'provider', name: name(data.name), model: name(data.model), balance, balanceState,
    ...(data.apiUnlimited === true && { apiUnlimited: true }),
    todayTokens: finiteUsage(data.todayTokens), totalTokens: finiteUsage(data.totalTokens) };
}

/** Read only the presentation fields of a connected host's response. */
export function decodePetUsage(value: unknown): PetUsageSnapshot {
  const data = record(value);
  if (data.kind === 'quota') return decodeQuota(data);
  if (data.kind === 'provider') return decodeProvider(data);
  if (data.kind === 'concurrent') return { kind: 'concurrent', accounts: count(data.accounts),
    tokens: finiteUsage(data.tokens), cost: finiteUsage(data.cost) };
  if (data.kind === 'unavailable') return UNAVAILABLE_PET_USAGE;
  throw new Error('Invalid pet usage response');
}
