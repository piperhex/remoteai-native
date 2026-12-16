import { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, BackHandler, Keyboard, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { protocols, type PortSource } from '../../vendor/shared/port-manager/protocol';
import { usePortManager, type PortManager } from '../../vendor/shared/port-manager/usePortManager';
import { ChatDevices } from '../chat/ChatDevices';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { t, useLanguage } from '../i18n';
import type { RemoteDevice } from '../types';
import { PortTree } from './PortTree';
import { usePortStyles } from './portStyles';

interface Props {
  device?: RemoteDevice;
  devices: RemoteDevice[];
  chooseDevice: (id: string) => void;
  source: PortSource;
  onBack: () => void;
}

function Header({ manager, device, choose, onBack }: {
  manager: PortManager; device: string; choose: () => void; onBack: () => void;
}) {
  const styles = usePortStyles();
  const ink = styles.primary.color;
  return <>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.discovery.back')} onPress={onBack}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
        <Ionicons name="chevron-back" size={24} color={ink} />
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>{t('client.portManager.title')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.portManager.refresh')}
        onPress={manager.refresh} disabled={!manager.canRefresh}
        style={({ pressed }) => [styles.button, (pressed || !manager.canRefresh) && styles.pressed]}>
        {manager.busy === 'read' ? <ActivityIndicator color={ink} /> :
          <Ionicons name="refresh-outline" size={20} color={ink} />}
      </Pressable>
    </View>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.settings.chooseAComputer')} onPress={choose}
        style={({ pressed }) => [styles.device, pressed && styles.pressed]}>
        <Ionicons name="desktop-outline" size={18} color={ink} />
        <Text numberOfLines={1} style={styles.primary}>{device}</Text>
        <Ionicons name="chevron-down" size={16} color={ink} />
      </Pressable>
      <Text style={styles.secondary}>{t('client.portManager.count', { count: manager.groups.length })}</Text>
    </View>
  </>;
}

function Toolbar({ manager }: { manager: PortManager }) {
  const styles = usePortStyles();
  const search = t('client.portManager.search');
  const toggle = t(manager.allOpen ? 'client.portManager.collapse' : 'client.portManager.expand');
  return <>
    <View style={styles.search}>
      <Ionicons name="search-outline" color={styles.meta.color} size={17} />
      <TextInput accessibilityLabel={search} placeholder={search} placeholderTextColor={styles.meta.color}
        value={manager.query} onChangeText={manager.search} style={styles.input} autoCorrect={false}
        autoCapitalize="none" returnKeyType="search" />
      {!!manager.query && <Pressable accessibilityRole="button" accessibilityLabel={t('client.portManager.cancel')}
        hitSlop={8} onPress={() => manager.search('')}>
        <Ionicons name="close-circle" size={18} color={styles.meta.color} />
      </Pressable>}
    </View>
    <View style={styles.tools}>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('client.portManager.protocol')} style={styles.filters}>
        {(['all', ...protocols] as const).map(value => <Pressable key={value} accessibilityRole="radio"
          accessibilityState={{ checked: manager.filter === value }} onPress={() => manager.chooseFilter(value)}
          style={({ pressed }) => [styles.filter, manager.filter === value && styles.active,
            pressed && styles.pressed]}>
          <Text style={styles.control}>{value === 'all' ? t('client.portManager.all') : value}</Text>
        </Pressable>)}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={toggle}
        disabled={!manager.groups.length} onPress={manager.toggleAll}
        style={({ pressed }) => [styles.fold, (!manager.groups.length || pressed) && styles.pressed]}>
        <Ionicons name={manager.allOpen ? 'contract-outline' : 'expand-outline'}
          size={16} color={styles.primary.color} />
        <Text style={styles.control}>{toggle}</Text>
      </Pressable>
    </View>
  </>;
}

function ConfirmEnd({ manager, device }: { manager: PortManager; device: string }) {
  const styles = usePortStyles();
  const process = manager.pending;
  useEffect(() => { if (process) Keyboard.dismiss(); }, [process]);
  if (!process) return null;
  const { port, pid, name } = process;
  const ending = manager.busy === 'end';
  const title = t('client.portManager.confirm');
  return <Modal visible transparent statusBarTranslucent onRequestClose={manager.cancel}>
    <View style={styles.modal}>
      <Pressable style={styles.backdrop} accessible={false} onPress={manager.cancel} />
      <View style={styles.card} accessibilityViewIsModal>
        <Text style={styles.heading} accessibilityRole="header">{title}</Text>
        <IndicatorScrollView label={title} thumbColor={styles.meta.color}>
          <Text style={styles.warning}>{t('client.portManager.warning', { device, port, pid, name })}</Text>
        </IndicatorScrollView>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" disabled={ending} onPress={manager.cancel}
            style={({ pressed }) => [styles.choice, (pressed || ending) && styles.pressed]}>
            <Text style={styles.control}>{t('client.portManager.cancel')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={ending} onPress={manager.confirm}
            accessibilityLabel={t('client.portManager.end')}
            style={({ pressed }) => [styles.choice, styles.confirm, (pressed || ending) && styles.pressed]}>
            {ending ? <ActivityIndicator color={styles.white.color} /> :
              <Text style={[styles.control, styles.white]}>{t('client.portManager.end')}</Text>}
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>;
}

export function PortsPage(props: Props) {
  useLanguage();
  const manager = usePortManager(props.source);
  const [choosing, setChoosing] = useState(false);
  const styles = usePortStyles();
  const device = props.device?.name || t('client.settings.chooseAComputer');
  const { onBack } = props;
  useEffect(() => {
    if (manager.pending || choosing) return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (manager.query) manager.search('');
      else onBack();
      return true;
    });
    return () => handler.remove();
  }, [manager.pending, manager.query, choosing, onBack]);
  return <View style={styles.page}>
    <Header manager={manager} device={device} choose={() => { Keyboard.dismiss(); setChoosing(true); }}
      onBack={onBack} />
    <Toolbar manager={manager} />
    {manager.notice && <Text accessibilityLiveRegion="polite"
      style={[styles.notice, manager.notice.error && styles.error]}>
      {t(manager.notice.key, manager.notice.values)}
    </Text>}
    {manager.status ? <View style={styles.status}>
      {manager.busy || manager.status === 'client.portManager.connecting' ?
        <ActivityIndicator color={styles.tcp.color} /> :
        <Ionicons name="hardware-chip-outline" size={32} color={styles.meta.color} />}
      <Text style={styles.message} accessibilityLiveRegion="polite">{t(manager.status)}</Text>
    </View> : <PortTree key={JSON.stringify([manager.filter, manager.query])} manager={manager} />}
    <ConfirmEnd manager={manager} device={device} />
    {choosing && <ChatDevices devices={props.devices} requireOnline onClose={() => setChoosing(false)}
      choose={id => { setChoosing(false); props.chooseDevice(id); }} />}
  </View>;
}
