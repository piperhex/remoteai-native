import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBookmarks } from '../../vendor/shared/browser/bookmarks/context';
import { homeShortcuts } from '../../vendor/shared/browser/bookmarks/homeShortcuts';
import { useDeviceMappings, type DeviceMappingEntry } from '../../vendor/shared/port-mapping/deviceRegistry';
import { marketText } from '../../vendor/shared/provider-market/i18n';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { useThemeColor } from '../theme/store';
import { textMetrics } from '../theme/text';
import { runningBrowserMappings, useMappingAddress, type BrowserDevice } from './browserMappings';
import { FULLSCREEN_CONTROL_SIZE } from '../components/useFullscreenControl';

interface HomeProps {
  devices: readonly BrowserDevice[];
  fullscreen: boolean;
  visit: (url: string) => void;
  bookmarks: () => void;
}

export function BrowserHome({ devices, visit, bookmarks, fullscreen }: HomeProps) {
  const text = marketText(useLanguage());
  const styles = useHomeStyles();
  const insets = useSafeAreaInsets();
  const mappings = runningBrowserMappings(useDeviceMappings(), devices);
  return <View style={styles.page}>
    <IndicatorScrollView fill label={text('market.browserHome')} thumbColor={styles.count.color}>
      <View style={[styles.content, fullscreen && { paddingTop: Math.max(8, insets.top) }]}>
        <BookmarkGrid visit={visit} bookmarks={bookmarks} fullscreen={fullscreen} />
        <View style={styles.card}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.section}>{text('market.browserHomeMappings')}</Text>
            {!!mappings.length && <Text style={styles.count}>{mappings.length}</Text>}
          </View>
          {!mappings.length && <Text style={styles.hint} textBreakStrategy="balanced">
            {text('market.browserHomeMappingsHint')}
          </Text>}
          {mappings.map((mapping, index) => <HomeMapping key={`${mapping.deviceId}:${mapping.entry.id}`}
            mapping={mapping} deviceName={devices.find(device => device.deviceId === mapping.deviceId)?.name}
            separator={index > 0} visit={visit} />)}
        </View>
      </View>
    </IndicatorScrollView>
  </View>;
}

function BookmarkGrid({ visit, bookmarks, fullscreen }: Omit<HomeProps, 'devices'>) {
  const text = marketText(useLanguage());
  const styles = useHomeStyles();
  const { width, fontScale } = useWindowDimensions();
  const { columns, total, items } = homeShortcuts(useBookmarks().entries, width, fontScale, useThemeColor());
  return <View style={styles.card}>
    <Pressable accessibilityRole="button" accessibilityLabel={text('market.bookmarkAll')}
      style={({ pressed }) => [styles.heading, fullscreen && styles.fullscreenHeading, pressed && styles.pressed]}
      onPress={bookmarks} onAccessibilityTap={bookmarks}>
      <Text style={styles.section}>{text('market.bookmarkAll')}</Text>
      {!!total && <Text style={styles.count}>{total}</Text>}
      <Ionicons name="chevron-forward" size={18} color={styles.count.color} />
    </Pressable>
    {!total ? <Text style={styles.hint} textBreakStrategy="balanced">{text('market.browserHomeBookmarksHint')}</Text>
      : <View style={styles.grid}>
        {items.map(item => <Pressable key={item.id} accessibilityRole="button"
          accessibilityLabel={item.title} accessibilityHint={item.url}
          style={({ pressed }) => [styles.link, { width: `${100 / columns}%` }, pressed && styles.pressed]}
          onPress={() => visit(item.url)} onAccessibilityTap={() => visit(item.url)}>
          <View style={[styles.mark, { backgroundColor: item.background }]}>
            <Text style={[styles.initial, { color: item.color }]}>{item.initial}</Text>
          </View>
          <Text style={styles.name} numberOfLines={2}>{item.title}</Text>
        </Pressable>)}
      </View>}
  </View>;
}

function HomeMapping({ mapping, deviceName, visit, separator }: {
  mapping: DeviceMappingEntry; deviceName?: string; visit: HomeProps['visit']; separator: boolean;
}) {
  const { title, device, address } = useMappingAddress(mapping, deviceName);
  const styles = useHomeStyles();
  return <Pressable accessibilityRole="button" onPress={() => visit(address)} onAccessibilityTap={() => visit(address)}
    style={({ pressed }) => [styles.row, separator && styles.separator, pressed && styles.pressed]}>
    <View style={styles.online} />
    <View style={styles.details}>
      <View style={styles.label}>
        <Text style={styles.mappingTitle}>{title}</Text>
        {!!device && <Text style={styles.count}>{device}</Text>}
      </View>
      <Text style={styles.address}>{address}</Text>
    </View>
    <Ionicons name="chevron-forward" size={18} color={styles.count.color} />
  </Pressable>;
}

const useHomeStyles = createThemedStyles(color => ({
  page: { flex: 1, backgroundColor: color('#f6f8f7', 'canvas') },
  content: { paddingTop: 8, paddingBottom: 16, paddingHorizontal: 14, gap: 12,
    width: '100%', maxWidth: 600, alignSelf: 'center' },
  card: { paddingTop: 4, paddingBottom: 12, borderRadius: 16, backgroundColor: color('#fff', 'surface') },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44,
    paddingVertical: 4, paddingHorizontal: 16, borderRadius: 12 },
  fullscreenHeading: { paddingRight: 16 + FULLSCREEN_CONTROL_SIZE },
  section: { ...textMetrics(16, 23), fontWeight: '600', color: color('#17211b', 'ink'), flex: 1 },
  count: { ...textMetrics(13, 19), color: color('#718078', 'muted') },
  hint: { ...textMetrics(13, 20), marginHorizontal: 16, marginBottom: 4, color: color('#62736b', 'muted') },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, paddingHorizontal: 6 },
  link: { alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 2, borderRadius: 12 },
  mark: { alignItems: 'center', justifyContent: 'center', minWidth: 46, minHeight: 46, borderRadius: 14 },
  initial: { ...textMetrics(20, 30), fontWeight: '600' },
  name: { ...textMetrics(12, 18), textAlign: 'center', color: color('#17211b', 'ink') },
  pressed: { backgroundColor: color('#e7f5f4', 'accentSoft') },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48,
    marginHorizontal: 16, paddingVertical: 8 },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color('#dfe8e3', 'border') },
  online: { width: 8, height: 8, borderRadius: 4, backgroundColor: color('#0b9b7c', 'accent') },
  details: { flex: 1, minWidth: 0 },
  label: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
  mappingTitle: { ...textMetrics(14, 20), fontWeight: '500', color: color('#17211b', 'ink') },
  address: { ...textMetrics(12, 18), color: color('#62736b', 'muted') },
}));
