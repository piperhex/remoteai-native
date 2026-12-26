import type { ReactNode } from 'react';
import { Platform, Text, View } from 'react-native';
import { useActiveDownloadCount } from '../../vendor/shared/downloads/useActiveDownloadCount';
import { t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { downloadManager } from './manager';

export function useDownloadCount(owner?: string) {
  return useActiveDownloadCount({ manager: downloadManager, owners: [owner], enabled: Platform.OS === 'android' });
}

export function DownloadCountIcon({ owner, children }: { owner?: string; children: ReactNode }) {
  const styles = useStyles();
  const count = useDownloadCount(owner);
  return <View style={styles.icon}>{children}<DownloadCountBadge count={count} overlay /></View>;
}

export function DownloadCountBadge({ count, overlay = false }: { count: number; overlay?: boolean }) {
  useLanguage();
  const styles = useStyles();
  if (!count) return null;
  return <Text style={[styles.badge, overlay && styles.overlay]} accessibilityLiveRegion="polite"
    accessibilityLabel={t('client.downloads.activeCount', { count })}>{count}</Text>;
}

const useStyles = createThemedStyles(color => ({
  icon: { position: 'relative', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  overlay: { position: 'absolute', top: -6, right: -10 },
  badge: {
    ...textMetrics(10, 12), minWidth: 17,
    paddingHorizontal: 4, borderRadius: 99, backgroundColor: color('#e5484d', 'danger'),
    color: '#fff', fontWeight: '700', textAlign: 'center',
  },
}));
