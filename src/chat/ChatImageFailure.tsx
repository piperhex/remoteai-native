import { Ionicons } from '@expo/vector-icons';
import { Text, View } from 'react-native';
import { imageFailureKey, imageFailureKeys } from '../../vendor/shared/conversation/imageGeneration';
import { t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { palette } from './styles';
import type { Item } from './types';

export function ChatImageFailure(props: { item: Item } | { items: Item[] }) {
  useLanguage();
  const styles = useFailureStyles();
  const reasons = 'item' in props ? [imageFailureKey(props.item)] : imageFailureKeys(props.items);
  return <>{reasons.map(reason => reason && <View key={reason} style={styles.notice}>
    <Ionicons name="alert-circle-outline" size={17} color={styles.text.color} style={styles.icon} />
    <Text accessibilityRole="alert" style={styles.text}>{t(reason)}</Text>
  </View>)}</>;
}

const useFailureStyles = createThemedStyles(color => ({
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, maxWidth: 400 },
  icon: { marginTop: 4 },
  text: { ...textMetrics(14, 22), flexShrink: 1, color: color(palette.danger, 'danger') },
}));
