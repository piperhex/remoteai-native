import { Pressable, Text } from 'react-native';
import { useStyles } from '../settings/styles';
import { useDeviceStyles } from './styles';

interface ActionProps { label: string; onPress: () => void; disabled: boolean }

export function DeviceSettingsAction({ label, onPress, disabled }: ActionProps) {
  const styles = useStyles();
  const device = useDeviceStyles();
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [device.secondary, (pressed || disabled) && styles.pressed]}>
    <Text style={device.secondaryText}>{label}</Text>
  </Pressable>;
}
