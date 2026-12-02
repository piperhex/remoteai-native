import { invoke } from '../platform/localBackend';
import { uiText } from '../localization/uiText';
import { claudeAccountError } from './claudeAccounts';
import { maskAccountEmail } from './privacy';

export type AntigravityRequest =
  | { action: 'list' }
  | { action: 'start'; accountId?: string }
  | { action: 'submit'; loginId: string; callbackUrl: string }
  | { action: 'cancel'; loginId: string }
  | { action: 'refresh' | 'delete'; id: string };

export interface AntigravityTransport { request<T>(request: AntigravityRequest): Promise<T> }
export interface AntigravityQuota {
  name: string; window?: string | null; remainingPercent?: number | null; resetsAt?: string | null;
}

export interface AntigravityUsage {
  models: AntigravityQuota[];
  windows: AntigravityQuota[];
  credits: { kind: string; amount: number }[];
}

export interface AntigravityAccount {
  id: string; email: string; plan: string; models: string[]; updatedAt: string;
  usage?: AntigravityUsage;
}
export interface AntigravityLogin { loginId: string; authorizationUrl: string }
export const localAntigravityAccounts: AntigravityTransport = {
  request: request => invoke('antigravity_account_request', { request }),
};

export function isAntigravityAccountId(id: string): boolean { return /^antigravity_[a-f\d]{32}$/i.test(id); }

export function antigravityDisplayName(id: string, name: string, privateMode: boolean): string {
  if (!privateMode || !isAntigravityAccountId(id)) return name;
  return `Antigravity · ${maskAccountEmail(name.replace(/^Antigravity · /, ''))}`;
}

export function antigravityPlan(tier: string): string {
  if (tier.startsWith('g1-pro-')) return uiText('client.antigravity.planPro');
  if (tier.startsWith('g1-ultra-')) return uiText('client.antigravity.planUltra');
  if (tier === 'free-tier') return uiText('client.antigravity.planFree');
  if (tier === 'standard-tier') return uiText('client.antigravity.planStandard');
  return uiText('client.conversation.unknownPlan');
}

export function antigravityError(error: unknown): string {
  const code = error instanceof Error ? error.message : String(error);
  const keys = ['networkFailed', 'projectUnavailable', 'noModels', 'managedAccount'] as const;
  const key = keys.find(key => code === `client.antigravity.${key}`);
  return key ? uiText(`client.antigravity.${key}`) : claudeAccountError(error);
}
