import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';
import { deviceLabelParts, discoveryEntriesFor } from '../../vendor/shared/navigation/discovery';
import { t, useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { DownloadCountBadge, useDownloadCount } from '../downloads/DownloadCountIcon';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { LoungeUnreadBadge } from '../lounge/LoungeMessage';
import { SshIcon } from '../ssh/SshIcon';
import { badgeCount } from '../../vendor/shared/webhooks/pending';
import { badgeAccessibility } from './badgeAccessibility';

const entryIcons = {
  mailbox: 'mail-outline',
  webhooks: 'webhook',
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
const entryIconSize = 32;
const columns = 2;
const rows = Array.from({ length: Math.ceil(entries.length / columns) },
  (_, index) => entries.slice(index * columns, (index + 1) * columns));
type DiscoveryDestination = typeof entries[number]['page'];
export const discoveryCanvas = '#f4f5f7';

function EntryIcon({ page, count }: { page: DiscoveryDestination; count: number }) {
  const styles = useStyles();
  const color = useThemeColor();
  const tint = page === 'devices' ? color('#198edb', 'info') : color('#0acb78', 'accent');
  if (page === 'ssh') return <SshIcon size={entryIconSize} color={tint} />;
  const icon = page === 'webhooks'
    ? <MaterialIcons name="webhook" size={entryIconSize} color={tint} accessible={false} />
    : <Ionicons name={entryIcons[page]} size={entryIconSize} color={tint} accessible={false} />;
  if (!count) return icon;
  return <View>{icon}<View style={styles.badge}>
    {page === 'downloads' ? <DownloadCountBadge count={count} /> : <LoungeUnreadBadge count={count} />}
  </View></View>;
}

export function DiscoveryPage({ owner, loungeUnread = 0, mailUnread = 0, webhookPending = 0, onOpen }: {
  owner?: string;
  loungeUnread?: number;
  mailUnread?: number;
  webhookPending?: number;
  onOpen: (page: DiscoveryDestination) => void;
}) {
  useLanguage();
  const styles = useStyles();
  const color = useThemeColor();
  const counts: Partial<Record<DiscoveryDestination, number>> = {
    lounge: loungeUnread, mailbox: mailUnread, downloads: useDownloadCount(owner), webhooks: badgeCount(webhookPending),
  };
  return <View style={styles.page}>
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>{t('client.discovery.title')}</Text>
    </View>
    <IndicatorScrollView fill label={t('client.discovery.title')} thumbColor={color('#838892', 'muted')}>
      <View style={styles.grid}>
        {rows.map(row => <View key={row[0].page} style={styles.row}>
          {row.map(({ page, label }) => {
            const name = t(label);
            const count = counts[page] ?? 0;
            const value = page === 'downloads' ? t('client.downloads.activeCount', { count }) : String(count);
            return <Pressable key={page} accessibilityRole="button"
              {...badgeAccessibility(name, count ? value : undefined)} onPress={() => onOpen(page)}
              style={({ pressed }) => [styles.cell, styles.card, pressed && styles.pressed]}>
              <EntryIcon page={page} count={count} />
              <View style={[styles.label, page === 'devices' && styles.deviceLabel]}>
                {(page === 'devices' ? deviceLabelParts(name) : [name]).map(part =>
                  <Text key={part} style={styles.labelText} textBreakStrategy="balanced">{part}</Text>)}
              </View>
            </Pressable>;
          })}
          {row.length === 1 && <View style={styles.cell} />}
        </View>)}
      </View>
    </IndicatorScrollView>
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
  page: { flex: 1, backgroundColor: color(discoveryCanvas, 'canvas') },
  header: { minHeight: 50, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  title: { ...textMetrics(18, 28), fontWeight: '600', color: color('#181818', 'ink') },
  grid: { paddingHorizontal: 10, paddingTop: 13, paddingBottom: 16, gap: 13 },
  row: { flexDirection: 'row', gap: 8 },
  cell: { flex: 1, minWidth: 0, paddingStart: 16 },
  badge: { position: 'absolute', top: -10, end: -6, minWidth: 48, alignItems: 'flex-end' },
  card: {
    minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderRadius: 10,
    backgroundColor: color('#fff', 'surface'), boxShadow: '0 2px 6px #1a24321a, 0 1px 2px #1a24320a',
  },
  label: { flex: 1, minWidth: 0, paddingEnd: 10 },
  deviceLabel: { flexDirection: 'row', flexWrap: 'wrap', paddingEnd: 6 },
  labelText: { ...textMetrics(17, 25), flexShrink: 1, fontWeight: '500', color: color('#181818', 'ink') },
  pressed: { opacity: 0.65 },
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 48, paddingHorizontal: 16 },
  backLabel: { ...textMetrics(16, 24), flexShrink: 1, color: color('#222', 'ink'), marginLeft: 4 },
}));
