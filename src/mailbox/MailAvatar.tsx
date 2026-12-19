import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mailTones, providerMarks, type MailTone } from '../../vendor/shared/mailbox/presentation';
import type { MailProvider } from '../../vendor/shared/mailbox/client';
import { useThemeMode } from '../theme/store';
import { useMailStyles } from './styles';

export function MailAvatar({ initial, tone, square = false }: { initial: string; tone: MailTone; square?: boolean }) {
  const styles = useMailStyles();
  const [backgroundColor, color] = mailTones[tone][useThemeMode()];
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[square ? styles.mark : styles.avatar, { backgroundColor }]}>
    {initial ? <Text style={[square ? styles.markText : styles.avatarText, { color }]}>{initial}</Text>
      : <Ionicons name="mail-outline" size={16} color={color} />}
  </View>;
}

export function MailProviderMark({ provider }: { provider: MailProvider }) {
  return <MailAvatar {...providerMarks[provider]} square />;
}

export function AllAccountsMark() {
  const styles = useMailStyles();
  const [backgroundColor, color] = mailTones.mint[useThemeMode()];
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.mark, { backgroundColor }]}>
    <Ionicons name="file-tray-stacked-outline" size={18} color={color} />
  </View>;
}
