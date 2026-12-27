import { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { BackHandler, Platform, Pressable, RefreshControl, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useDiscoveryReference } from '../../vendor/shared/chat/DiscoveryReferences';
import { sshReference } from '../../vendor/shared/conversation/sshReferences';
import { ContextPressable, type MenuPoint } from '../components/ContextPressable';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { DiscoveryMenu } from './LibraryMenu';
import type { GuiToolsClient } from '../../vendor/shared/remote-chat/guiTools';
import { sshLabel } from '../../vendor/shared/terminal/sshProfiles';
import {
  useSshDiscovery, useSshDiscoveryTerminal, type MobileSshDirectory, type SshMenuAction, type SshTerminalHost,
} from '../../vendor/shared/terminal/useSshDiscovery';
import { displayError, t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { useThemeColor } from '../theme/store';
import { ChatTerminal } from '../chat/ChatTerminal';
import { SshQuickConnectSheet } from '../chat/terminal/SshQuickConnectSheet';
import { SshConnectionSheet } from '../chat/terminal/SshConnectionSheet';
import { SshButton } from '../chat/terminal/SshControls';
import { DiscoveryBackButton } from './DiscoveryPage';
import { SshIcon } from '../ssh/SshIcon';
import { SshDevicePicker } from './SshDevicePicker';

export function SshPage({ client, directory, onBack }: {
  client: GuiToolsClient['terminal']; directory: MobileSshDirectory; onBack: () => void;
}) {
  useLanguage();
  const styles = useStyles();
  const color = useThemeColor();
  const { saved, picker, choose, menuAction, close, terminals, editor, edit, closeEditor } =
    useSshDiscovery(client, directory,
      { name: t('client.connectionAttempts.local'), platform: Platform.OS === 'ios' ? 'iOS' : 'Android' });
  const reference = useDiscoveryReference('ssh', sshReference);
  const [anchor, setAnchor] = useState<MenuPoint & { id: string; title: string }>();
  const target = anchor && saved.profiles.find(item => item.id === anchor.id);
  useEffect(() => {
    if (!anchor) return;
    if (!target || saved.loading || saved.error) { setAnchor(undefined); return; }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setAnchor(undefined);
      return true;
    });
    return () => subscription.remove();
  }, [anchor, target, saved.loading, saved.error]);
  return <GestureHandlerRootView style={styles.page}>
    <View style={styles.header}>
      <View style={styles.headerSide}><DiscoveryBackButton onBack={onBack} /></View>
      <Text accessibilityRole="header" style={styles.title}>{t('client.discovery.ssh')}</Text>
      <View style={[styles.headerSide, styles.headerRight]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('client.ssh.createAction')}
          onPress={() => edit()} style={({ pressed }) => [styles.create, pressed && styles.pressed]}>
          <Ionicons name="add" size={20} color={color('#07b775', 'accent')} accessible={false} />
          <Text style={styles.createLabel}>{t('client.ssh.createAction')}</Text>
        </Pressable>
      </View>
    </View>
    <IndicatorScrollView fill label={t('client.ssh.savedConnections')} thumbColor={styles.hint.color} refreshControl={
      <RefreshControl refreshing={saved.loading} onRefresh={() => void saved.refresh()} />}>
      <View style={styles.content}>
        <View style={styles.section}><Text style={styles.hint}>{t('client.ssh.savedConnections')}</Text>
          <SshButton label={t('client.ssh.refresh')} disabled={saved.loading} onPress={() => void saved.refresh()} />
        </View>
        {terminals.map(host => <HostTerminal key={host.device.deviceId} host={host}
          choose={menuAction} close={close} />)}
        {!!saved.error && <Text accessibilityRole="alert" style={styles.error}>{displayError(saved.error)}</Text>}
        {saved.profiles.map(item => <View key={item.id} style={styles.row}>
          <ContextPressable title={item.name || sshLabel(item)} disabled={saved.loading || !!saved.error}
            select={() => { if (!anchor) choose(item); }}
            openMenu={point => setAnchor({ ...point, id: item.id, title: item.name || sshLabel(item) })}
            style={({ pressed }) => [styles.connection, pressed && styles.pressed]}>
            <SshIcon size={24} color={color('#07b775', 'accent')} />
            <View style={styles.labels}><Text style={styles.name}>{item.name || sshLabel(item)}</Text>
              {!!item.name && <Text style={styles.hint}>{sshLabel(item)}</Text>}</View>
            <Ionicons name="chevron-forward" size={20} color={color('#777', 'muted')} />
          </ContextPressable>
          <Pressable accessibilityRole="button"
            accessibilityLabel={t('client.ssh.editConnection', { name: item.name || sshLabel(item) })}
            disabled={saved.loading || !!saved.error} onPress={() => edit(item)}
            style={({ pressed }) => [styles.edit, pressed && styles.pressed]}>
            <Ionicons name="create-outline" size={22} color={color('#777', 'muted')} />
          </Pressable>
        </View>)}
        {!saved.loading && !saved.error && !saved.profiles.length && <View style={styles.empty}>
          <Text style={styles.name}>{t('client.ssh.noSavedConnections')}</Text>
          <Text style={styles.hint}>{t('client.ssh.emptyConnectionsHint')}</Text>
        </View>}
      </View>
    </IndicatorScrollView>
    {anchor && target && <DiscoveryMenu anchor={anchor} actions={reference.actions(target)}
      busy={reference.busy} close={() => setAnchor(undefined)} />}
    {picker && <SshDevicePicker picker={picker} />}
    {editor && <SshConnectionSheet settingsOnly api={client.ssh} initial={editor.profile} cwd=""
      connected={closeEditor} dispose={client.close} close={closeEditor} />}
  </GestureHandlerRootView>;
}

function HostTerminal({ host, choose, close }: {
  host: SshTerminalHost; choose: (action: SshMenuAction) => void; close: () => void;
}) {
  const styles = useStyles();
  const panel = useSshDiscoveryTerminal(host);
  const { client, cwd, ready, device } = host;
  const { profile } = panel;
  return <>
    {panel.tabs.length > 0 && <Pressable accessibilityRole="button" onPress={panel.toggle}
      style={({ pressed }) => [styles.terminal, pressed && styles.pressed]}>
      <Ionicons name="terminal-outline" color={styles.createLabel.color} size={20} />
      <Text style={styles.hint}>{t('client.projectBrowser.terminal')}</Text>
      <Text style={styles.terminalHost}>{device.name}</Text>
      <Ionicons name="chevron-forward" color={styles.hint.color} size={18} />
    </Pressable>}
    <ChatTerminal client={client} cwd={cwd} active connected={ready} hideTrigger panel={panel}
      deviceName={device.name} chooseSsh={value => { panel.hide(); choose(value); }} />
    {profile && <SshQuickConnectSheet key={profile.id} api={client.ssh} profile={profile} cwd={cwd}
      connected={panel.adopt} dispose={client.close} close={close} />}
  </>;
}

const useStyles = createThemedStyles(color => ({
  page: { flex: 1, backgroundColor: color('#ededed', 'canvas') },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingVertical: 6 },
  headerSide: { flex: 1, minWidth: 0 },
  headerRight: { alignItems: 'flex-end' },
  title: { ...textMetrics(18, 28), fontWeight: '600', textAlign: 'center', color: color('#181818', 'ink') },
  create: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 16, minHeight: 48 },
  createLabel: { ...textMetrics(16, 24), flexShrink: 1, color: color('#07b775', 'accent') },
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 },
  terminal: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: color('#fff', 'surface'),
    borderRadius: 12, minHeight: 48, paddingHorizontal: 16, paddingVertical: 8 },
  terminalHost: { ...textMetrics(14, 22), flex: 1, textAlign: 'right', color: color('#181818', 'ink') },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 12, paddingBottom: 20 },
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: 12,
    backgroundColor: color('#fff', 'surface') },
  connection: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, paddingRight: 4 },
  edit: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  labels: { flex: 1, gap: 4 },
  name: { ...textMetrics(17, 26), color: color('#181818', 'ink'), fontWeight: '500' },
  hint: { ...textMetrics(14, 22), flexShrink: 1, color: color('#777', 'muted') },
  error: { ...textMetrics(14, 22), color: color('#d9534f', 'danger') },
  empty: { paddingVertical: 32, gap: 8, alignItems: 'center' },
  pressed: { opacity: 0.65 },
}));
