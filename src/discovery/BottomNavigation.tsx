import { Ionicons } from '@expo/vector-icons';
import { Pressable, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { primaryNavigationPage } from '../../vendor/shared/navigation/discovery';
import type { MobileTab } from '../../vendor/shared/navigation/useMobileTabNavigation';
import { DownloadCountIcon } from '../downloads/DownloadCountIcon';
import { t, useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { LoungeUnread } from '../lounge/LoungeMessage';
import { badgeAccessibility } from './badgeAccessibility';

const TABLET_MIN_SHORT_SIDE = 600;
const PHONE_TAB = { iconSize: 25, minHeight: 44 };
const TABLET_TAB = { iconSize: 29, minHeight: 48 };

export interface BottomNavigationProps {
  activePage: string;
  owner?: string;
  loungeUnread?: number;
  mailUnread?: number;
  webhookPending?: number;
  onChange: (page: MobileTab) => void;
}

export function BottomNavigation({ activePage, owner, loungeUnread = 0, mailUnread = 0, webhookPending = 0,
  onChange }: BottomNavigationProps) {
  const resolveThemeColor = useThemeColor();
  const styles = useStyles();
  const { width, height } = useWindowDimensions();
  const { iconSize, minHeight } = Math.min(width, height) >= TABLET_MIN_SHORT_SIDE ? TABLET_TAB : PHONE_TAB;
  const itemStyle = [styles.navItem, { minHeight }];
  useLanguage();
  const settingsActive = ['admin', 'about', 'settings'].includes(activePage);
  const discoveryActive = activePage !== 'browser' && primaryNavigationPage(activePage) === 'discover';
  const unread = loungeUnread + mailUnread + webhookPending;
  // Keep the home-indicator area inside the navigation background.
  return <SafeAreaView edges={['bottom']} style={styles.bottomNavigation} accessibilityRole="tablist">
    <Pressable accessibilityRole="tab" accessibilityLabel={t('client.app.chat')}
      accessibilityState={{ selected: activePage === 'chat' }}
      onPress={() => onChange('chat')} style={itemStyle}>
      <Ionicons name="chatbubble-outline" size={iconSize}
        color={activePage === 'chat' ? resolveThemeColor('#00c98b', 'accent') : resolveThemeColor('#858991', 'muted')} />
    </Pressable>
    <Pressable accessibilityRole="tab" accessibilityLabel={t('client.configLabels.browser')}
      accessibilityState={{ selected: activePage === 'browser' }}
      onPress={() => onChange('browser')} style={itemStyle}>
      <Ionicons name="globe-outline" size={iconSize} color={activePage === 'browser'
        ? resolveThemeColor('#00c98b', 'accent') : resolveThemeColor('#858991', 'muted')} />
    </Pressable>
    <Pressable accessibilityRole="tab" accessibilityLabel={t('client.app.accounts')}
      accessibilityState={{ selected: activePage === 'accounts' }}
      onPress={() => onChange('accounts')} style={itemStyle}>
      <Ionicons name={activePage === 'accounts' ? 'people' : 'people-outline'}
        size={iconSize} color={activePage === 'accounts'
          ? resolveThemeColor('#00c98b', 'accent') : resolveThemeColor('#858991', 'muted')} />
    </Pressable>
    <Pressable accessibilityRole="tab"
      {...badgeAccessibility(t('client.discovery.title'), unread ? String(unread) : undefined)}
      accessibilityState={{ selected: discoveryActive }}
      onPress={() => onChange('discover')} style={itemStyle}>
      <LoungeUnread count={unread}><DownloadCountIcon owner={unread ? undefined : owner}>
        <Ionicons name={discoveryActive ? 'compass' : 'compass-outline'} size={iconSize}
          color={discoveryActive ? resolveThemeColor('#00c98b', 'accent') : resolveThemeColor('#858991', 'muted')} />
      </DownloadCountIcon></LoungeUnread>
    </Pressable>
    <Pressable accessibilityRole="tab" accessibilityLabel={t('client.app.settings')}
      accessibilityState={{ selected: settingsActive }}
      onPress={() => onChange('settings')} style={itemStyle}>
      <Ionicons name="settings" size={iconSize}
        color={settingsActive ? resolveThemeColor('#00c98b', 'accent') : resolveThemeColor('#858991', 'muted')} />
    </Pressable>
  </SafeAreaView>;
}

const useStyles = createThemedStyles(color => ({
  bottomNavigation: {
    flexDirection: 'row', backgroundColor: color('#fff', 'surface'),
    borderTopWidth: 1, borderTopColor: color('#dce8df', 'border'),
    shadowColor: '#314c3d', shadowOpacity: 0.08, shadowRadius: 8, elevation: 10,
  },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center' },
}));
