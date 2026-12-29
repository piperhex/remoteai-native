import { useEffect, useMemo, useState } from 'react';
import { BackHandler } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { sample } from '../vendor/shared/accounts/testing/antigravityAccount';
import { useAntigravityAccounts } from '../vendor/shared/accounts/useAntigravityAccounts';
import type { AntigravityRequest, AntigravityTransport } from '../vendor/shared/accounts/antigravityAccounts';
import { AccountComputer } from '../src/accounts/AccountComputer';
import { AntigravityAccountCard } from '../src/accounts/AntigravityAccountCard';
import { AccountList, AccountOverview, AccountToolbar } from '../src/accounts/AccountOverview';
import { ThemeStatusBar } from '../src/theme/ThemeStatusBar';
import { useStyles } from '../src/accounts/styles';
import { t } from '../src/i18n';
import type { RemoteDevice } from '../src/types';

const computers: RemoteDevice[] = ['Work PC', 'Home PC',
  ...Array.from({ length: 24 }, (_, index) => `Device ${index + 1}`)].map((name, index) => ({
  name, deviceId: name, online: true, localProxyRunning: index === 0,
  platform: 'windows', capabilities: [], lastSeenAt: sample.updatedAt,
}));

function accounts(proxyRunning: boolean): AntigravityTransport {
  let active = false;
  let deleted = false;
  return { request: async <T,>(request: AntigravityRequest) => {
    if (request.action === 'list') return (deleted ? [] : [{ ...sample, proxyRunning, active }]) as T;
    if (request.action === 'start') return { loginId: 'test-login',
      authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=sample' } as T;
    if (request.action === 'activate' || request.action === 'deactivate') {
      if (!proxyRunning || request.id !== sample.id) throw new Error('client.officialAccounts.invalidRequest');
      active = request.action === 'activate';
    }
    if (request.action === 'delete' && !active) deleted = true;
    return undefined as T;
  } };
}

export function AntigravityAccountsFixture({ close, manyDevices }: { close: () => void; manyDevices: boolean }) {
  const online = useMemo(() => manyDevices ? computers.filter(item => item.name !== 'Home PC')
    : computers.slice(0, 2), [manyDevices]);
  const [privateMode, privacy] = useState(true);
  const [id, chooseDevice] = useState(online[0].deviceId);
  const device = online.find(entry => entry.deviceId === id)!;
  const transports = useMemo(() => online.map(item => accounts(item.localProxyRunning)), [online]);
  const management = useAntigravityAccounts(transports[online.indexOf(device)], true);
  const s = useStyles();
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => back.remove();
  }, [close]);
  return <SafeAreaProvider><SafeAreaView style={s.page}>
    <ThemeStatusBar />
    <AccountList>
      <AccountOverview accountCount={management.accounts.length} onlineDeviceCount={online.length}
        refreshBusy={management.busy} refreshingUsage={false} consumingQuota={false} canConsumeQuota={false}
        privateMode={privateMode} onTogglePrivacy={() => privacy(value => !value)}
        onRefreshUsage={management.refreshAll} onConsumeQuota={() => {}} />
      <AccountToolbar updatedAt={t('client.accounts.notRefreshed')} onAddAccount={() => {}}
        computer={<AccountComputer {...{ device, online, chooseDevice, management }} />} />
      {management.accounts.map(account => <AntigravityAccountCard key={account.id} account={account}
        manager={management} privateMode={privateMode} />)}
    </AccountList>
  </SafeAreaView></SafeAreaProvider>;
}
