import type { Language } from '../localization/language';
import { guiLocale, uiText } from '../localization/uiText';
import { remainingTone, resetLabel } from './format';
import type { AntigravityQuota, AntigravityUsage } from './antigravityAccounts';

export function quotaDisplay(quota: AntigravityQuota, language: Language) {
  const value = quota.remainingPercent;
  const percent = value == null ? undefined : new Intl.NumberFormat(guiLocale(),
    { style: 'percent', maximumFractionDigits: 1 }).format(value / 100);
  const reset = quota.resetsAt ? Date.parse(quota.resetsAt) / 1000 : undefined;
  return {
    label: percent ? uiText('client.accounts.remainingQuota.8e22d4', { value1: percent }) : '—',
    resets: reset ? resetLabel(reset, language, 'oneWeek') : undefined,
    tone: remainingTone(value ?? 0),
  } as const;
}

export function creditDisplay(credits: AntigravityUsage['credits']) {
  const numbers = new Intl.NumberFormat(guiLocale());
  return credits.map(credit => ({
    kind: credit.kind,
    label: numbers.format(credit.amount) + (credits.length > 1 ? ` ${credit.kind.replaceAll('_', ' ')}` : ''),
  }));
}
