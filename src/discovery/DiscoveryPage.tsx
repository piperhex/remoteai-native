import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';
import { discoveryEntriesFor } from '../../vendor/shared/navigation/discovery';
import { t, useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { DownloadCountBadge } from '../downloads/DownloadCountIcon';
import { SheetGestureScrollView } from '../components/SheetScrollGesture';
import { LoungeUnreadBadge } from '../lounge/LoungeMessage';
import { SshIcon } from '../ssh/SshIcon';

const entryIcons = {
  mailbox: 'mail-outline',
  boards: 'easel-outline',
  notes: 'document-text-outline',
  workbooks: 'grid-outline',
  presentations: 'albums-outline',
  'mind-map': 'git-network-outline',
  lounge: 'cafe-outline',
  files: 'folder-open-outline',
  devices: 'server-outline',
  ssh: SshIcon,
  'port-mappings': 'swap-horizontal-outline',
  ports: 'hardware-chip-outline',
  totp: 'shield-checkmark-outline',
  downloads: 'download-outline',
  'token-summary': 'bar-chart-outline',
} as const;

const entries = discoveryEntriesFor(entryIcons, 'mobile');
const entryIconSize = 23;
type DiscoveryDestination = typeof entries[number]['page'];

export function DiscoveryPage({ owner, loungeUnread = 0, mailUnread = 0, onOpen }: {
  owner?: string;
  loungeUnread?: number;
  mailUnread?: number;
  onOpen: (page: DiscoveryDestination) => void;
}) {
  useLanguage();
  const styles = useStyles();
  const color = useThemeColor();
  return <View style={styles.page}>
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>{t('client.discovery.title')}</Text>
    </View>
    <SheetGestureScrollView style={styles.list} contentContainerStyle={styles.content}
      accessibilityLabel={t('client.discovery.title')} showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled">
      {entries.map(entry => <Pressable key={entry.page} accessibilityRole="button"
        accessibilityLabel={entry.page === 'mailbox' ? t(entry.label) : undefined}
        accessibilityValue={entry.page === 'mailbox' && mailUnread ? { text: String(mailUnread) } : undefined}
        onPress={() => onOpen(entry.page)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        {entry.page === 'ssh' ? <SshIcon size={entryIconSize} color={color('#07b775', 'accent')} />
          : <Ionicons name={entryIcons[entry.page]} size={entryIconSize}
            color={entry.page === 'devices' ? color('#3984db', 'info') : color('#07b775', 'accent')} />}
        <Text style={styles.label}>{t(entry.label)}</Text>
        {entry.page === 'downloads' && <DownloadCountBadge owner={owner} />}
        {entry.page === 'lounge' && <LoungeUnreadBadge count={loungeUnread} />}
        {entry.page === 'mailbox' && <LoungeUnreadBadge count={mailUnread} />}
        <Ionicons name="chevron-forward" size={18} color={color('#b2b2b2', 'muted')} />
      </Pressable>)}
    </SheetGestureScrollView>
  </View>;
}

export function DiscoveryBackButton({ onBack }: { onBack: () => void }) {
  useLanguage();
  const styles = useStyles();
  const color = useThemeColor();
  return <Pressable accessibilityRole="button" accessibilityLabel={t('client.discovery.back')}
    onPress={onBack} style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
    <Ionicons name="chevron-back" size={22} color={color('#222', 'ink')} />
    <Text style={styles.backLabel}>{t('client.discovery.title')}</Text>
  </Pressable>;
}

const useStyles = createThemedStyles(color => ({
  page: { flex: 1, backgroundColor: color('#ededed', 'canvas') },
  header: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  title: { ...textMetrics(18, 28), fontWeight: '600', color: color('#181818', 'ink') },
  list: { flex: 1 },
  content: { paddingVertical: 4 },
  row: {
    flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 4,
    paddingHorizontal: 8, paddingVertical: 6, marginBottom: 10,
    backgroundColor: color('#fff', 'surface'),
  },
  label: { ...textMetrics(15, 23), flex: 1, color: color('#181818', 'ink') },
  pressed: { opacity: 0.65 },
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 48, paddingHorizontal: 16 },
  backLabel: { ...textMetrics(16, 24), flexShrink: 1, color: color('#222', 'ink'), marginLeft: 4 },
}));
