import { uiText } from '../localization/uiText';
import { officialAccountError } from './officialAccountError';
import { maskAccountEmail } from './privacy';
import { isAntigravityAccountId } from './source';

export { isAntigravityAccountId };

export type AntigravityRequest =
  | { action: 'list' }
  | { action: 'start'; accountId?: string }
  | { action: 'submit'; loginId: string; callbackUrl: string }
  | { action: 'cancel'; loginId: string }
  | { action: 'refresh' | 'delete' | 'activate' | 'deactivate'; id: string };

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
  /** Older hosts support account management without external routing. */
  active?: boolean;
  proxyRunning?: boolean;
}
export interface AntigravityLogin { loginId: string; authorizationUrl: string }

/** The list and the switch always refer to the same computer, including on a phone. */
export function antigravityExternalAction(account: Pick<AntigravityAccount, 'active' | 'proxyRunning'>) {
  if (account.proxyRunning === undefined) return undefined;
  const active = Boolean(account.active);
  const disabled = !active && !account.proxyRunning;
  return {
    kind: active ? 'deactivate' as const : 'activate' as const,
    disabled,
    label: uiText(active ? 'client.accounts.cancel' : 'client.accounts.switch'),
    hint: disabled ? uiText('client.workspaceActions.startTheLocalProxyOnThisComputerFirst') : undefined,
  };
}

type AccountHost = { localProxyRunning: boolean; activeProviderId?: string | null };

export function accountRouteRevision(device: AccountHost | undefined, revision: number) {
  return device && JSON.stringify([device.localProxyRunning, device.activeProviderId, revision]);
}

export function antigravityDisplayName(id: string, name: string, privateMode: boolean): string {
  if (!privateMode || !isAntigravityAccountId(id)) return name;
  return `Antigravity · ${maskAccountEmail(name.replace(/^Antigravity · /, ''))}`;
}

/** Keep the original address searchable without rendering it in the row or its tooltip. */
export function antigravityPickerLabel(
  choice: { id: string; name: string; searchDetail?: string }, privateMode: boolean,
) {
  const name = antigravityDisplayName(choice.id, choice.name, privateMode);
  const searchDetail = name === choice.name ? choice.searchDetail : `${choice.name} ${choice.searchDetail ?? ''}`;
  return { name, searchDetail };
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
  if (code === 'client.errorsCodexGui.turnOnProxyModeFirst'
    || code === 'client.errors.theSwitchDidNotCompletePleaseTryAgain') return uiText(code);
  const keys = ['networkFailed', 'projectUnavailable', 'noModels', 'managedAccount'] as const;
  const key = keys.find(key => code === `client.antigravity.${key}`);
  return key ? uiText(`client.antigravity.${key}`) : officialAccountError(error);
}
