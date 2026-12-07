import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { TurnEntry } from './turnPresentation';
import { t, useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { ChatRequestError } from './ChatRequestError';
import { palette } from './styles';

interface Props {
  entry: Extract<TurnEntry, { kind: 'error' }>;
  onOpen: (turnId: string, errorId: string) => void;
}

export function ChatRequestErrorGroup({ entry, onOpen }: Props) {
  const [expanded, setExpanded] = useState(false);
  const styles = useStyles();
  const color = useThemeColor();
  useLanguage();
  const latest = <ChatRequestError turn={entry.turn} record={entry.error}
    onOpen={() => onOpen(entry.turn.id, entry.error.id)} />;
  if (!entry.earlier?.length) return latest;
  return <View>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={styles.toggle}
        hitSlop={{ top: 4, bottom: 4 }}
        accessibilityHint={t(expanded ? 'client.chat.collapse' : 'client.chat.expand')}
        onPress={() => setExpanded(value => !value)}>
        <Ionicons name={expanded ? 'chevron-down' : 'chevron-forward'} size={14} color={color(palette.muted, 'muted')} />
        <Text style={styles.count}>×{entry.earlier.length + 1}</Text>
      </Pressable>
      <View style={styles.latest}>{latest}</View>
    </View>
    {expanded && <View style={styles.earlier}>{entry.earlier.map(({ turn, record }) =>
      <ChatRequestError key={JSON.stringify([turn.id, record.id])} turn={turn} record={record} historical
        onOpen={() => onOpen(turn.id, record.id)} />)}</View>}
  </View>;
}

const useStyles = createThemedStyles(color => ({
  header: { flexDirection: 'row', alignItems: 'flex-start', minHeight: 28, gap: 8 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 3 },
  count: { color: color(palette.muted, 'muted'), ...textMetrics(12, 20) },
  latest: { flex: 1, minWidth: 0 },
  earlier: { marginStart: 9, marginVertical: 4, paddingStart: 12, gap: 6, borderStartWidth: 1,
    borderColor: color(palette.border, 'border') },
}));
