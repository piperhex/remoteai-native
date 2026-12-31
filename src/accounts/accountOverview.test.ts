import { expect, it, vi } from 'vitest';
import { compactUsageUpdated } from '../../vendor/shared/accounts/format';
import { getInterfaceLanguage, setInterfaceLanguage } from '../../vendor/shared/localization/interfaceLanguage';

it('renders localized account and device totals on engines without Intl.PluralRules', async () => {
  const original = getInterfaceLanguage();
  vi.stubGlobal('Intl', Object.assign(Object.create(Intl), { PluralRules: undefined }));
  try {
    const { t } = await import('../i18n');
    setInterfaceLanguage('zh');
    expect(t('client.accounts.summaryCount', { count: 3 })).toBe('3 个账号');
    setInterfaceLanguage('en');
    expect(t('client.accounts.summaryOnline', { count: 1 })).toBe('1 device online');
    expect(t('client.accounts.summaryOnline', { count: 2 })).toBe('2 devices online');
    setInterfaceLanguage('ru');
    expect(t('client.accounts.summaryCount', { count: 2 })).toBe('2 аккаунта');
    expect(t('client.accounts.summaryCount', { count: 5 })).toBe('5 аккаунтов');
    setInterfaceLanguage('ja');
    expect(t('client.accounts.summaryCount', { count: 3 })).toBe('3 アカウント');
  } finally {
    vi.unstubAllGlobals();
    setInterfaceLanguage(original);
  }
});

it('uses 24-hour local time for current usage on both native and web timestamps', () => {
  const now = new Date(2026, 10, 8, 14, 55);
  const fetched = new Date(2026, 10, 8, 14, 54);
  expect(compactUsageUpdated(fetched.toISOString(), 'zh', now)).toBe('14:54 更新');
  expect(compactUsageUpdated(fetched.getTime(), 'en', now)).toBe('Updated 14:54');
  expect(compactUsageUpdated(new Date(2026, 10, 8).getTime(), 'en', now)).toBe('Updated 00:00');
});

it('retains the date for older readings and handles absent or invalid cached usage', () => {
  const now = new Date(2026, 10, 8, 0, 5);
  const older = new Date(2026, 10, 7, 23, 59);
  expect(compactUsageUpdated(older.toISOString(), 'zh', now)).toMatch(/11\D07.*23:59 更新/);
  expect(compactUsageUpdated(new Date(2025, 10, 8).getTime(), 'en', now)).toContain('2025');
  for (const invalid of [null, 'invalid', NaN]) {
    expect(compactUsageUpdated(invalid, 'zh', now)).toBe('未刷新');
  }
});
