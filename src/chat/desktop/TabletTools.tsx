import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { t } from '../../i18n';

export function TabletTools({ expanded, toggle, direct, toggleDirect, keyboard, toggleKeyboard, rotate, stats,
  toggleStats, close }: {
  expanded: boolean; toggle: () => void; direct: boolean; toggleDirect: () => void;
  keyboard: boolean; toggleKeyboard: () => void; rotate: () => void; stats: boolean;
  toggleStats: () => void; close: () => void;
}) {
  return <View style={s.tools}>
    <Tool icon={expanded ? 'chevron-forward' : 'ellipsis-horizontal'}
      label={t('client.tabletDisplay.toolbar')} active={expanded}
      onPress={toggle} />
    {expanded && <>
      <Tool icon={direct ? 'hand-left-outline' : 'move-outline'} active={direct}
        label={t(direct ? 'client.remoteDesktop.switchToMouseMode' : 'client.remoteDesktop.switchToTouchMode')}
        onPress={toggleDirect} />
      <Tool icon="keypad-outline" label={t('client.remoteDesktop.keyboard')} active={keyboard}
        onPress={toggleKeyboard} />
      <Tool icon="phone-landscape-outline" label={t('client.mobile.rotate')}
        onPress={rotate} />
      <Tool icon="stats-chart-outline" label={t('client.tabletDisplay.stats')} active={stats}
        onPress={toggleStats} />
      <Tool icon="close" label={t('client.tabletDisplay.stop')} onPress={close} danger />
    </>}
  </View>;
}

function Tool({ icon, label, active, danger, onPress }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; active?: boolean; danger?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }}
    style={({ pressed }) => [s.tool, (active || pressed) && s.active]} onPress={onPress}>
    <Ionicons name={icon} size={21} color={danger ? '#ff9999' : '#fff'} />
  </Pressable>;
}

const s = StyleSheet.create({
  tools: { flexDirection: 'row', flexWrap: 'wrap', borderRadius: 22, backgroundColor: '#171c28da', padding: 2 },
  tool: { width: 42, minHeight: 42, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  active: { backgroundColor: '#304b78' },
});
