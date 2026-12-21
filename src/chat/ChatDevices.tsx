import { useRef, useState } from 'react';
import { Pressable, Text, View, type PressableStateCallbackType } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Feather from '@expo/vector-icons/Feather';
import { useDeviceMenu, type ChooseDevice } from '../../vendor/shared/remote-chat/useDeviceMenu';
import { useDeviceLinks } from '../../vendor/shared/remote-chat/deviceConnections';
import type { ChatComputer } from '../../vendor/shared/remote-chat/devices';
import { computerDetails, onlineComputersFirst } from '../../vendor/shared/remote-chat/devices';
import { BottomSheet } from '../components/BottomSheet';
import { ContextPressable, type MenuPoint } from '../components/ContextPressable';
import { DeviceDisconnectMenu, DeviceLinkIcon } from './ChatDeviceLink';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { t, useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import type { RemoteDevice } from '../types';
import { palette } from './styles';

const SHEET_INSET = 16;
const BACK_EVENT_WINDOW_MS = 100;

export function ChatDevices({ devices, choose, onClose, requireOnline = false, phones, phone, agentHub }: {
  agentHub?: boolean;
  devices: RemoteDevice[]; choose: ChooseDevice; onClose: () => void; requireOnline?: boolean;
  phones?: ChatComputer[]; phone?: ChatComputer;
}) {
  useLanguage();
  const styles = useStyles();
  const color = useThemeColor();
  const menu = useDeviceMenu(phones);
  const { target } = menu;
  const linkFor = useDeviceLinks();
  const [anchor, setAnchor] = useState<MenuPoint & { id: string }>();
  const items = [...menu.phones, ...onlineComputersFirst(devices)];
  const entry = agentHub && anchor ? items.find(item => item.deviceId === anchor.id) : undefined;
  const link = entry && linkFor(entry);
  const closeMenu = () => setAnchor(undefined);
  // A later reconnect must never restore an action from a previous connection.
  if (anchor && !link?.connected) closeMenu();
  const overlay = anchor && entry && link?.connected && <DeviceDisconnectMenu point={anchor} name={entry.name}
    close={closeMenu} disconnect={link.disconnect} />;
  const returnedAt = useRef(-Infinity);
  const back = () => {
    // Android can deliver the same press via both the modal window and the legacy Back key.
    const now = performance.now();
    if (now - returnedAt.current < BACK_EVENT_WINDOW_MS) return;
    returnedAt.current = now;
    if (overlay) return closeMenu();
    if (!target) return onClose();
    menu.back();
  };
  const title = t(target ? 'client.phoneChat.host' : 'client.settings.chooseAComputer');
  const rowStyle = ({ pressed }: PressableStateCallbackType) => [styles.card, pressed && styles.pressed];
  const Root = agentHub ? GestureHandlerRootView : View;
  return <BottomSheet fullWidthContent hideHeader horizontalPadding={SHEET_INSET} visible title={title}
    onClose={onClose} onBack={back} overlay={overlay}>
    <Root style={styles.scroll}>
    <IndicatorScrollView key={target?.deviceId ?? ''} label={title} thumbColor={styles.detail.color}>
      <View style={styles.list}>
        {target && <>
          <Pressable accessibilityRole="button" accessibilityLabel={t('client.mobile.back')} onPress={menu.back}
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
            <Feather name="chevron-left" size={18} color={styles.name.color} />
            <Text style={[styles.name, styles.identity]}>{title}</Text>
          </Pressable>
          <Text style={[styles.detail, styles.hint]}>{t('client.phoneChat.hint', { phone: target.name })}</Text>
        </>}
        {items.map(device => {
          const isPhone = menu.phones.includes(device);
          const selected = isPhone && phone?.deviceId === device.deviceId;
          const details = computerDetails(device);
          const tone = device.online ? color(palette.green, 'accent') : color(palette.danger, 'danger');
          const disabled = !isPhone && (requireOnline || !!target) && !device.online;
          const connection = agentHub ? linkFor(device) : undefined;
          const select = () => {
            if (overlay) return;
            if (isPhone) return menu.open(device);
            if (target) choose(device.deviceId, target);
            else choose(device.deviceId);
          };
          const presence = t(device.online ? 'client.chat.online' : 'client.chat.offline');
          const label = isPhone ? t('client.phoneChat.choose', { phone: device.name }) : device.name;
          const status = connection &&
            t(connection.connected ? 'client.mobile.connected' : 'client.mobile.notConnected');
          const description = [label, details, presence, status].filter(Boolean).join(' · ');
          const body = <>
            {connection && <DeviceLinkIcon connected={connection.connected} phone={isPhone} online={device.online} />}
            {!connection && isPhone && <Feather name="smartphone" size={18} color={styles.name.color} />}
            <View style={styles.identity}>
              <Text style={styles.name}>{device.name}</Text>
              {!!details && <Text style={styles.detail}>{details}</Text>}
            </View>
            <View style={styles.status}>
              <View style={[styles.dot, { backgroundColor: tone }]} />
              <Text style={[styles.statusText, { color: tone }]}>{presence}</Text>
            </View>
            {selected && <Feather name="check" size={16} color={styles.name.color} />}
            {isPhone && <Feather name="chevron-right" size={16} color={styles.name.color} />}
          </>;
          if (connection && !disabled) return <ContextPressable key={device.deviceId} title={description}
            selected={selected} select={select} style={rowStyle}
            openMenu={connection.connected ? point => setAnchor({ ...point, id: device.deviceId }) : undefined}>
            {body}
          </ContextPressable>;
          return <Pressable key={device.deviceId} accessibilityRole="button" disabled={disabled}
            accessibilityState={{ disabled, selected }} accessibilityLabel={connection ? description : undefined}
            onPress={select} style={rowStyle}>{body}</Pressable>;
        })}
        {target && !devices.some(item => item.online)
          ? <Text style={styles.detail}>{t('client.phoneChat.noHost')}</Text>
          : !items.length && <Text style={styles.detail}>
          {t('client.chat.openRemoteAiOnYourComputerAndSignInWith')}
        </Text>}
      </View>
    </IndicatorScrollView>
    </Root>
  </BottomSheet>;
}

const useStyles = createThemedStyles(color => ({
  scroll: { flexShrink: 1 },
  list: { width: '100%', maxWidth: 400 + 2 * SHEET_INSET, alignSelf: 'center', gap: 6, paddingHorizontal: SHEET_INSET },
  card: { minHeight: 48, paddingVertical: 6, paddingHorizontal: 12, borderWidth: 1, borderRadius: 12,
    borderColor: color(palette.border, 'border'), flexDirection: 'row', alignItems: 'center', gap: 10 },
  pressed: { backgroundColor: color(palette.pale, 'accentSoft') },
  identity: { flex: 1, minWidth: 0 },
  hint: { marginHorizontal: 12, marginBottom: 6 },
  name: { ...textMetrics(16, 22), color: color(palette.ink, 'ink'), fontWeight: '700' },
  detail: { ...textMetrics(13, 18), color: color(palette.muted, 'muted') },
  status: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statusText: { ...textMetrics(13, 18), fontWeight: '600' },
  dot: { width: 6, height: 6, borderRadius: 3 },
}));
