import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { marketText } from '../../vendor/shared/provider-market/i18n';
import { useLanguage } from '../i18n';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SHEET_HORIZONTAL_PADDING } from '../components/SheetScrollView';
import { useThemeColor } from '../theme/store';
import { useBrowserAgents } from './BrowserAgentContext';
import { useBrowserListStyles } from './browserListStyles';

export function BrowserAgentPicker({ close }: { close: () => void }) {
  const agents = useBrowserAgents();
  const text = marketText(useLanguage());
  const color = useThemeColor();
  const styles = useBrowserListStyles();
  useEffect(() => { void agents.refresh(); }, [agents.refresh]);
  const title = text('market.browserAgentProfile');
  const choices = [{ id: 'system', name: text('market.browserAgentSystem') },
    { id: 'chrome', name: text('market.browserAgentChrome') },
    ...agents.profiles];
  return <BottomSheet visible title={title} onClose={close} maxWidth={400} fullWidthContent>
    <IndicatorScrollView label={title} thumbColor={color('#838892', 'muted')}>
      <View style={{ paddingHorizontal: SHEET_HORIZONTAL_PADDING }}>
        {choices.map(({ id, name }) => <Pressable key={id} accessibilityRole="radio" accessibilityLabel={name}
          accessibilityState={{ checked: agents.selected === id }} style={styles.row} onPress={() => agents.select(id)}>
          <Text style={[styles.title, styles.details]}>{name}</Text>
          <Ionicons name={agents.selected === id ? 'radio-button-on' : 'radio-button-off'}
            size={22} color={color('#0b8065', 'accent')} />
        </Pressable>)}
        {agents.saveError && <Text accessibilityRole="alert" style={styles.error}>{text('market.browserFailed')}</Text>}
        {agents.offline && <Text style={styles.secondary}>{text('market.browserAgentOffline')}</Text>}
      </View>
    </IndicatorScrollView>
  </BottomSheet>;
}
