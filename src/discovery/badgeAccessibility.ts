import { Platform } from 'react-native';

export function badgeAccessibility(label: string, value?: string) {
  // Android can keep the old count when accessibilityValue is removed. Update its label atomically
  // so a cleared badge is announced correctly without remounting the focused tab.
  if (Platform.OS === 'android') return { accessibilityLabel: value ? [label, value].join(', ') : label };
  return { accessibilityLabel: label, accessibilityValue: value ? { text: value } : undefined };
}
