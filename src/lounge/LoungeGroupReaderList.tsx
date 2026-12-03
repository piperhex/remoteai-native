import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutRectangle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { accountName } from '../../vendor/shared/lounge/names';
import type { LoungeAccount } from '../../vendor/shared/lounge/types';
import { Modal } from '../components/Modal';
import { t } from '../i18n';
import { useLoungeStyles } from './styles';
import { createLoungeStyles } from './theme';

const WIDTH = 240;
const MAX_HEIGHT = 300;
const EDGE = 8;
const GAP = 6;

function listPosition(anchor: LayoutRectangle, viewport: LayoutRectangle) {
  const width = Math.min(WIDTH, viewport.width - EDGE * 2);
  const left = Math.max(EDGE, Math.min(anchor.x + anchor.width - width, viewport.width - EDGE - width));
  const below = viewport.height - anchor.y - anchor.height - GAP;
  const above = anchor.y - GAP;
  const openAbove = below - EDGE < MAX_HEIGHT && above > below;
  return { left, width, maxHeight: Math.max(0, Math.min(MAX_HEIGHT, (openAbove ? above : below) - EDGE)),
    ...(openAbove ? { bottom: viewport.height - anchor.y + GAP } : { top: anchor.y + anchor.height + GAP }) };
}

export function LoungeGroupReaderList({ anchor, readers, close }: {
  anchor: RefObject<View | null>; readers: LoungeAccount[]; close: () => void;
}) {
  const styles = useListStyles();
  const lounge = useLoungeStyles();
  const surface = useRef<View>(null);
  const [viewport, setViewport] = useState<LayoutRectangle>();
  const [position, setPosition] = useState<ReturnType<typeof listPosition>>();
  useLayoutEffect(() => {
    if (!viewport) return;
    let active = true;
    surface.current?.measureInWindow((left, top) => {
      anchor.current?.measureInWindow((x, y, width, height) => {
        if (active) setPosition(listPosition({ x: x - left, y: y - top, width, height }, viewport));
      });
    });
    return () => { active = false; };
  }, [anchor, viewport]);
  return <Modal transparent statusBarTranslucent={false} animationType="none" onRequestClose={close}>
    <SafeAreaView style={styles.fill}>
      <View ref={surface} collapsable={false} style={styles.fill}
        onLayout={event => setViewport(event.nativeEvent.layout)}>
        <Pressable onPress={close} style={StyleSheet.absoluteFill} accessibilityRole="button"
          accessibilityLabel={t('client.lounge.cancel')} />
        {position && <View testID="lounge-group-reader-panel" style={[styles.panel, position]}>
          <Text accessibilityRole="header" style={[lounge.rowTitle, styles.title]}>
            {t('client.lounge.groupReadersTitle')}</Text>
          <ScrollView persistentScrollbar keyboardShouldPersistTaps="handled" style={styles.scroll}>
            {!readers.length && <Text style={[lounge.muted, styles.row]}>{t('client.lounge.groupReadersEmpty')}</Text>}
            {readers.map(reader => <View key={reader.id} style={styles.row}>
              <Text style={lounge.rowTitle}>{accountName(reader)}</Text>
              <Text style={lounge.muted}>{reader.account}</Text>
            </View>)}
          </ScrollView>
        </View>}
      </View>
    </SafeAreaView>
  </Modal>;
}

const useListStyles = createLoungeStyles(color => ({
  fill: { flex: 1 },
  panel: { position: 'absolute', borderRadius: 10, borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: color('#fff', 'surface'), borderColor: color('#d5dfe6', 'border'),
    elevation: 6, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  title: { marginHorizontal: 12, marginTop: 8, marginBottom: 4, fontWeight: '600' },
  scroll: { flexGrow: 0, borderBottomLeftRadius: 10, borderBottomRightRadius: 10 },
  row: { paddingHorizontal: 12, paddingVertical: 5 },
}));
