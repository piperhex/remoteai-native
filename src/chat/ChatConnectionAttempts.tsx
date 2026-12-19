import Feather from '@expo/vector-icons/Feather';
import { Pressable, Text, View } from 'react-native';
import type { AttemptSource } from '../../vendor/shared/remote-chat/connectionAttempts';
import { useConnectionAttempts } from '../../vendor/shared/remote-chat/useConnectionAttempts';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SHEET_HORIZONTAL_PADDING } from '../components/SheetScrollView';
import { t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';

export function ChatConnectionAttempts({ source }: { source?: AttemptSource }) {
  useLanguage();
  const css = useStyles();
  const { filter, filters, setFilter, rows } = useConnectionAttempts(t, source);
  return <>
    <View style={css.filters}>
      {filters.map(({ path, label }) => <Pressable key={path} onPress={() => setFilter(path)}
        accessibilityRole="button" accessibilityState={{ selected: path === filter }}
        style={({ pressed }) => [css.filter, path === filter && css.active, pressed && css.pressed]}>
        <Text style={[css.filterLabel, path === filter && css.ink]}>{label}</Text>
      </Pressable>)}
    </View>
    {!rows.length ? <View style={css.empty} accessibilityLiveRegion="polite">
      <Feather name="clock" size={24} color={css.muted.color} accessible={false} />
      <Text style={css.emptyLabel}>{t('client.connectionAttempts.empty')}</Text>
    </View> : <IndicatorScrollView key={filter} fill label={t('client.connectionAttempts.title')}
      thumbColor={css.muted.color}>
      <View style={css.list}>{rows.map((row, index) => <View key={row.id} style={[css.row, index > 0 && css.divider]}>
        <View style={css.header}>
          <View style={[css.badge, row.path === 'direct' && css.direct]}>
            <Text style={[css.path, row.path === 'direct' && css.directLabel]}>{row.name}</Text>
          </View>
          <Text style={css.time}>{row.time}</Text>
        </View>
        <Text selectable style={css.message}>{row.message}</Text>
        {row.addresses.length ? row.addresses.map(({ label, value }) =>
          <View key={`${label}-${value}`} style={css.address}>
            <Text style={css.muted}>{label}</Text>
            <Text selectable style={css.value}>{value}</Text>
          </View>) : <Text style={css.muted}>{t('client.connectionAttempts.unknown')}</Text>}
      </View>)}</View>
    </IndicatorScrollView>}
  </>;
}

const useStyles = createThemedStyles(color => {
  const ink = color('#17251f', 'ink');
  const muted = color('#637269', 'muted');
  const canvas = color('#f4f6f5', 'canvas');
  return {
    filters: { flexDirection: 'row', gap: 4, padding: 4, backgroundColor: canvas, borderRadius: 12,
      marginHorizontal: SHEET_HORIZONTAL_PADDING, marginBottom: 8 },
    filter: { flex: 1, minWidth: 0, minHeight: 34, paddingHorizontal: 4, paddingVertical: 4, borderRadius: 9,
      alignItems: 'center', justifyContent: 'center' },
    filterLabel: { ...textMetrics(14, 21), fontWeight: '600', color: muted },
    active: { backgroundColor: color('#fff', 'surface'), elevation: 1 },
    ink: { color: ink },
    pressed: { opacity: 0.78 },
    empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10,
      paddingHorizontal: SHEET_HORIZONTAL_PADDING },
    emptyLabel: { ...textMetrics(14, 22), textAlign: 'center', color: muted },
    list: { paddingHorizontal: SHEET_HORIZONTAL_PADDING, paddingBottom: 20 },
    row: { paddingVertical: 12, gap: 2 },
    divider: { borderTopWidth: 1, borderColor: color('#eeeeef', 'border') },
    header: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, justifyContent: 'space-between' },
    badge: { paddingHorizontal: 8, borderRadius: 6, backgroundColor: canvas },
    direct: { backgroundColor: color('#edf7f0', 'accentSoft') },
    path: { ...textMetrics(12, 18), fontWeight: '600', color: color('#245e91', 'info') },
    directLabel: { color: color('#11694a', 'accent') },
    time: { ...textMetrics(12, 19), color: muted, fontVariant: ['tabular-nums'] },
    message: { ...textMetrics(14, 22), fontWeight: '600', color: ink },
    address: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 },
    muted: { ...textMetrics(12, 19), color: muted, flexShrink: 1 },
    value: { ...textMetrics(12, 19), color: ink, flexShrink: 1, writingDirection: 'ltr' },
  };
});
