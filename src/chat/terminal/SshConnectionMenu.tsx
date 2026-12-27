import { IndicatorScrollView } from '../../components/IndicatorScrollView';
import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import type { SshApi } from '../../../vendor/shared/terminal/ssh';
import { sshLabel, type SshProfile } from '../../../vendor/shared/terminal/sshProfiles';
import type { TerminalInfo } from '../../../vendor/shared/terminal/types';
import { useSshProfiles } from '../../../vendor/shared/terminal/useSshProfiles';
import type { SshMenuAction } from '../../../vendor/shared/terminal/useSshDiscovery';
import { BottomSheet } from '../../components/BottomSheet';
import { displayError, t, useLanguage } from '../../i18n';
import { SshConnectionSheet } from './SshConnectionSheet';
import { SshQuickConnectSheet } from './SshQuickConnectSheet';
import { SshButton } from './SshControls';
import { useSshStyles } from './sshStyles';

export function SshConnectionMenu({ api, cwd, connected, dispose, close, chooseSsh }: {
  api: SshApi; cwd: string; connected: (info: TerminalInfo) => void;
  dispose: (id: string) => Promise<void>; close: () => void;
  chooseSsh?: (action: SshMenuAction) => void;
}) {
  useLanguage();
  const styles = useSshStyles();
  const saved = useSshProfiles(api.profiles, false);
  const [dialog, setDialog] = useState<{ profile?: SshProfile }>();
  const select = (action: SshMenuAction) => {
    if (chooseSsh) { close(); chooseSsh(action); }
    else setDialog(typeof action === 'string' ? {} : { profile: action });
  };
  if (dialog?.profile) return <SshQuickConnectSheet api={api} cwd={cwd} profile={dialog.profile}
    connected={connected} dispose={dispose} close={close} />;
  if (dialog) return <SshConnectionSheet api={api} cwd={cwd}
    connected={connected} dispose={dispose} close={close} />;

  const title = t('client.ssh.savedConnections');
  return <BottomSheet visible title={title} onClose={close} fullWidthContent horizontalPadding={16} maxWidth={400}>
    <IndicatorScrollView label={title} thumbColor={styles.hint.color}>
      <View style={[styles.content, { paddingHorizontal: 16 }]}>
        <View style={styles.row}>
          <SshButton label={t('client.ssh.new')} onPress={() => select('new')} />
          <SshButton label={t('client.ssh.refresh')} disabled={saved.loading}
            onPress={() => void saved.refresh()} />
        </View>
        {saved.loading && <ActivityIndicator />}
        {!!saved.error && <Text accessibilityRole="alert" style={styles.error}>{displayError(saved.error)}</Text>}
        {saved.profiles.map(profile => <SshButton key={profile.id} label={profile.name || sshLabel(profile)}
          disabled={saved.loading || !!saved.error} onPress={() => select(profile)} />)}
        {!saved.loading && !saved.error && !saved.profiles.length && <Text style={styles.hint}>
          {t('client.ssh.noSavedConnections')}</Text>}
        <SshButton label={t('client.ssh.manage')} onPress={() => select('settings')} />
      </View>
    </IndicatorScrollView>
  </BottomSheet>;
}
