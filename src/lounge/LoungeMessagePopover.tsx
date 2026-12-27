import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { messageMenuActions } from '../../vendor/shared/lounge/messageMenuActions';
import {
  MESSAGE_MENU_PADDING, messageMenuMaxHeight, messageMenuPosition, messageMenuSize, type MenuAnchor,
} from '../../vendor/shared/lounge/messageMenuLayout';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { Modal } from '../components/Modal';
import { t } from '../i18n';
import { textMetrics } from '../theme/text';
import { useLoungeColor } from './theme';

const icons = { copy: 'copy-outline', reply: 'chatbox-ellipses-outline', reference: 'hardware-chip-outline',
  direct: 'chatbubbles-outline', block: 'ban-outline', profile: 'person-outline' } as const;
const MENU_COLOR = '#5b5b5b';

export type LoungeActionKey = keyof typeof icons;

export function LoungeMessagePopover({ anchor, viewport, actions, select, close, history, copying, error }: {
  anchor: MenuAnchor; viewport: MenuAnchor; actions: ReturnType<typeof messageMenuActions>;
  select(key: LoungeActionKey): void; close(): void; history?: boolean; copying?: boolean; error?: boolean;
}) {
  const color = useLoungeColor();
  const { fontScale } = useWindowDimensions();
  const [menuHeight, setMenuHeight] = useState(0);
  const { width, columns } = messageMenuSize({
    actionCount: actions.length, viewportWidth: viewport.width, fontScale,
    reference: actions.some(action => action.key === 'reference'),
  });
  const position = messageMenuPosition({ anchor, menu: { width, height: menuHeight }, viewport });
  // Only the history window measures bubbles from behind the Android status bar.
  return <Modal transparent statusBarTranslucent={history} animationType="fade" onRequestClose={close}>
    <View style={styles.overlay}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button"
        accessibilityLabel={t('client.lounge.cancel')} />
      <View accessibilityViewIsModal onLayout={event => setMenuHeight(event.nativeEvent.layout.height)}
        style={[styles.menu, { width, maxHeight: messageMenuMaxHeight(viewport.height),
          left: position.left, top: position.top, opacity: menuHeight ? 1 : 0 }]}>
        <View pointerEvents="none" style={[styles.arrow, { left: position.arrow - 5 },
          position.above ? { bottom: -5 } : { top: -5 }]} />
        <IndicatorScrollView label={t('client.lounge.messageActions')} thumbColor={color('#687c89', 'muted')}>
          <View style={styles.content}>
            <View style={styles.actions}>{actions.map(action => <Pressable key={action.key}
              accessibilityRole="button" accessibilityLabel={t(action.label)} disabled={copying}
              onPress={() => select(action.key)}
              style={({ pressed }) => [styles.action, { width: `${100 / columns}%` }, pressed && styles.pressed]}>
              <Ionicons name={icons[action.key]} size={20} color="#fff" accessible={false} />
              <Text style={styles.label} textBreakStrategy="balanced">{t(action.label)}</Text>
            </Pressable>)}</View>
            {error && <Text accessibilityRole="alert" style={styles.label}>
              {t('client.lounge.messageCopyFailed')}
            </Text>}
          </View>
        </IndicatorScrollView>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1 },
  menu: { position: 'absolute', borderRadius: 12, backgroundColor: MENU_COLOR,
    elevation: 8, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
  arrow: { position: 'absolute', width: 10, height: 10, borderRadius: 2,
    backgroundColor: MENU_COLOR, transform: [{ rotate: '45deg' }] },
  content: { paddingVertical: 2, paddingHorizontal: MESSAGE_MENU_PADDING },
  actions: { flexDirection: 'row', flexWrap: 'wrap' },
  action: { minHeight: 60, alignItems: 'center', gap: 4,
    paddingTop: 9, paddingBottom: 6, paddingHorizontal: 4, borderRadius: 8 },
  label: { ...textMetrics(12, 18), color: '#fff', textAlign: 'center', flexShrink: 1 },
  pressed: { backgroundColor: '#ffffff20' },
});
