import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { FULLSCREEN_CONTROL_SIZE, useFullscreenControl } from '../../components/useFullscreenControl';
import { t } from '../../i18n';

export function TabletTools({ visible, expanded, expand, direct, toggleDirect, keyboard, toggleKeyboard,
  rotate, stats, toggleStats, close, children }: {
  visible: boolean; expanded: boolean; expand: (open: boolean) => void; direct: boolean; toggleDirect: () => void;
  keyboard: boolean; toggleKeyboard: () => void; rotate: () => void; stats: boolean;
  toggleStats: () => void; close: () => void; children?: ReactNode;
}) {
  const control = useFullscreenControl(() => expand(false), 'tools');
  return <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={control.onLayout}>
    {visible && control.ready && <>
      {children && <View pointerEvents="none" style={[s.position, control.detailStyle]}>
        {children}
      </View>}
      <View style={[s.position, control.position]} {...control.handlers}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('client.tabletDisplay.toolbar')}
          accessibilityState={{ expanded }} onPress={() => { if (control.canPress()) expand(!expanded); }}
          style={({ pressed }) => [s.ball, expanded && s.open, pressed && s.pressed]}>
          {expanded || direct ? <Ionicons name={expanded ? 'remove' : 'ellipsis-horizontal'} color="#fff" size={24} />
            : <MaterialCommunityIcons name="mouse" size={22} color="#fff" />}
        </Pressable>
      </View>
      {expanded && <View style={[s.tools, control.menuStyle]} onLayout={control.onMenuLayout}>
        <Tool icon={direct ? 'mouse' : 'hand-left-outline'}
          label={t(direct ? 'client.remoteDesktop.switchToMouseMode' : 'client.remoteDesktop.switchToTouchMode')}
          onPress={toggleDirect} />
        <Tool icon="keypad-outline" label={t('client.remoteDesktop.keyboard')} active={keyboard}
          onPress={toggleKeyboard} />
        <Tool icon="phone-landscape-outline" label={t('client.mobile.rotate')}
          onPress={rotate} />
        <Tool icon="stats-chart-outline" label={t('client.tabletDisplay.stats')} active={stats}
          onPress={toggleStats} />
        <Tool icon="close" label={t('client.tabletDisplay.stop')} onPress={close} danger />
      </View>}
    </>}
  </View>;
}

function Tool({ icon, label, active, danger, onPress }: {
  icon: keyof typeof Ionicons.glyphMap | 'mouse'; label: string; onPress: () => void;
  active?: boolean; danger?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }}
    style={({ pressed }) => [s.tool, (active || pressed) && s.active]} onPress={onPress}>
    {icon === 'mouse' ? <MaterialCommunityIcons name="mouse" size={22} color="#fff" />
      : <Ionicons name={icon} size={21} color={danger ? '#ff9999' : '#fff'} />}
  </Pressable>;
}

const s = StyleSheet.create({
  position: { position: 'absolute' },
  ball: { width: FULLSCREEN_CONTROL_SIZE, height: FULLSCREEN_CONTROL_SIZE, borderRadius: FULLSCREEN_CONTROL_SIZE / 2,
    backgroundColor: '#171c28e6', borderWidth: 1, borderColor: '#ffffff55', elevation: 5,
    alignItems: 'center', justifyContent: 'center' },
  open: { backgroundColor: '#304b78', borderColor: '#94b7ef' },
  pressed: { opacity: 0.8 },
  tools: { position: 'absolute', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-evenly',
    borderRadius: 24, backgroundColor: '#171c28ee', paddingVertical: 1, elevation: 4 },
  tool: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  active: { backgroundColor: '#304b78' },
});
