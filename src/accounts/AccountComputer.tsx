import { useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { accountColors as colors } from './styles';
import type { useDeviceAntigravity } from './useDeviceAntigravity';

export function AccountComputer({ device, online, chooseDevice, management }: ReturnType<typeof useDeviceAntigravity>) {
  useLanguage();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const s = useStyles();
  const { width, fontScale } = useWindowDimensions();
  if (!device) return null;
  const title = t('client.officialAccounts.selectDevice');
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityValue={{ text: device.name }}
      disabled={management.busy} style={[s.select, { width: Math.min(width * 0.45, 140 * fontScale) }]}
      onPress={() => setOpen(true)}>
      <Text style={s.label} numberOfLines={1}>{device.name}</Text>
      <Feather name="chevron-down" size={15} color={s.icon.color} />
    </Pressable>
    {open && <BottomSheet visible fullWidthContent title={title} onClose={close} onBack={close}>
      <IndicatorScrollView label={title} thumbColor={s.icon.color}>
        {online.map(entry => <Pressable key={entry.deviceId} accessibilityRole="button"
          accessibilityState={{ selected: entry.deviceId === device.deviceId }}
          onPress={() => { chooseDevice(entry.deviceId); close(); }}>
          <View style={s.option}>
            <Text style={s.label}>{entry.name}</Text>
            {entry.deviceId === device.deviceId && <Feather name="check" color={s.check.color} size={18} />}
          </View>
        </Pressable>)}
      </IndicatorScrollView>
    </BottomSheet>}
  </>;
}

const useStyles = createThemedStyles(color => ({
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5,
    minHeight: 36, paddingHorizontal: 9, borderRadius: 9,
    backgroundColor: color('#fff', 'surface'), borderWidth: 1, borderColor: color(colors.track, 'border') },
  label: { ...textMetrics(14, 20), color: color(colors.ink, 'ink'), flexShrink: 1 },
  icon: { color: color(colors.muted, 'muted') },
  check: { color: color(colors.green, 'accent') },
  option: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 10, paddingHorizontal: 20, gap: 8 },
}));
