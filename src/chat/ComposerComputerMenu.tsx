import Feather from '@expo/vector-icons/Feather';
import { useRef, useState } from 'react';
import { Animated, Pressable, Text, View, type FlatListProps } from 'react-native';
import { useDeviceAccess } from '../androidDevice/bridge';
import { useDevicePanel } from '../androidDevice/panels';
import { ScrollIndicatorThumb } from '../components/ScrollIndicatorThumb';
import { displayError, t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { useThemeColor } from '../theme/store';
import { textMetrics } from '../theme/text';
import { useComputerCandidates } from '../../vendor/shared/chat/useComputerCandidates';
import { canReferenceDevice, computerCandidates, computerReference, computerStatus,
  type LoadRemoteComputers, type RemoteComputer } from '../../vendor/shared/conversation/computerReferences';
import type { AttachmentReference } from '../../vendor/shared/conversation/attachmentTypes';
import { computerDetails, isAndroidDevice } from '../../vendor/shared/remote-chat/devices';

function DeviceList(props: FlatListProps<RemoteComputer>) {
  const styles = useStyles();
  const offset = useRef(new Animated.Value(0)).current;
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const scroll = Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], { useNativeDriver: true });
  return <View style={styles.list} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
    <Animated.FlatList {...props} onContentSizeChange={(_, height) => setContent(height)}
      onScroll={scroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} />
    <ScrollIndicatorThumb viewport={viewport} content={content} offset={offset} color={styles.detail.color} />
  </View>;
}

export function ComposerComputerMenu(props: {
  query: string; ready: boolean; load?: LoadRemoteComputers;
  choose: (reference: AttachmentReference) => void; close: () => void;
}) {
  useLanguage();
  const styles = useStyles();
  const color = useThemeColor();
  const { query, ready, load, choose, close } = props;
  const result = useComputerCandidates({ active: true, connected: ready, load });
  const local = useDeviceAccess();
  const show = useDevicePanel();
  const onPhone = (item: RemoteComputer) => isAndroidDevice(item) && local.deviceId === item.deviceId;
  const entries = ready ? computerCandidates(result.items.map(item => onPhone(item)
    ? { ...item, online: item.online && local.online, androidAccess: local.mode } : item), query) : [];
  const title = t('client.wifiDebug.choose');
  return <View accessibilityLabel={title} style={styles.root}>
    <View style={styles.heading}>
      <Text style={styles.detail}>#@ {title}</Text>
      <Pressable accessibilityRole="button"
        accessibilityLabel={t('client.mobile.close', { value1: title })}
        onPress={close} hitSlop={8}>
        <Feather name="x" size={18} color={color('#777', 'muted')} />
      </Pressable>
    </View>
    <DeviceList data={entries} keyExtractor={computer => computer.deviceId}
      keyboardShouldPersistTaps="always" nestedScrollEnabled
      renderItem={({ item }) => <View style={styles.row}>
        <Pressable accessibilityRole="menuitem" disabled={!canReferenceDevice(item)}
          onPress={() => choose(computerReference(item))}
          style={({ pressed }) => [styles.option, pressed && styles.pressed, !canReferenceDevice(item) && styles.unavailable]}>
          <Feather name={isAndroidDevice(item) ? 'smartphone' : 'monitor'} size={18} color={color('#777', 'muted')} />
          <View style={styles.text}>
            <Text style={styles.title}>{computerReference(item).name}</Text>
            <Text style={styles.detail}>{computerDetails(item)} · {t(computerStatus(item))} · {item.deviceId}</Text>
          </View>
        </Pressable>
        {onPhone(item) && local.mode === 'basic' && <Pressable accessibilityRole="button"
          accessibilityLabel={t('client.wifiDebug.entry')} onPress={() => show('wifi')} style={styles.settings}>
          <Feather name="settings" size={18} color={color('#12785f', 'accent')} />
        </Pressable>}
      </View>}
      ListFooterComponent={<>
        {!ready && <Text style={styles.message}>{t('client.chat.connectToSendAMessage')}</Text>}
        {ready && result.loading && <Text style={styles.message}>{t('client.mobile.loading')}</Text>}
        {ready && !!result.error && <Text accessibilityRole="alert" style={styles.message}>
          {displayError(result.error)}</Text>}
        {ready && !result.loading && !result.error && !entries.length && <Text style={styles.message}>
          {t('client.wifiDebug.empty')}</Text>}
      </>} />
  </View>;
}

const useStyles = createThemedStyles(color => ({
  root: { flexShrink: 1, maxWidth: 400 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
  list: { maxHeight: 250, flexShrink: 1, marginHorizontal: -10 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 },
  settings: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' },
  option: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 10, borderRadius: 12 },
  text: { flex: 1, minWidth: 0 },
  title: { ...textMetrics(14, 21), color: color('#161616', 'ink') },
  detail: { ...textMetrics(12, 18), color: color('#777', 'muted') },
  message: { ...textMetrics(12, 18), color: color('#777', 'muted'), margin: 12 },
  unavailable: { opacity: 0.55 },
  pressed: { backgroundColor: color('#f2f2f2', 'elevated') },
}));
