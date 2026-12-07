import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Pressable, Text, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { t, useLanguage } from '../../i18n';
import { marketText } from '../../../vendor/shared/provider-market/i18n';
import { useThemeColor } from '../../theme/store';
import { useMappingBrowserStyles } from './mappingBrowserStyles';
import { MappingPreviewActivity } from './MappingPreviewActivity';
import type { useMappingBrowser } from './useMappingBrowser';

type Browser = ReturnType<typeof useMappingBrowser>;
// Unfocused native inputs otherwise retain the caret's horizontal scroll at the URL's end.
const ADDRESS_START = { start: 0, end: 0 };

function ToolbarButton({ icon, label, onPress, disabled, expanded }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void;
  disabled?: boolean; expanded?: boolean;
}) {
  const styles = useMappingBrowserStyles();
  const color = useThemeColor();
  return <Pressable accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ disabled: !!disabled, expanded }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.icon, disabled && styles.disabled, pressed && styles.pressed]}>
    <Ionicons name={icon} size={21} color={color('#0b8065', 'accent')} />
  </Pressable>;
}

export function MappingBrowserToolbar({ browser, compact, settingsOpen, openSettings, incognito,
  onLayout, tabCount, newTab, manageTabs, modeMenu, openModeMenu }: {
  modeMenu?: 'exit' | 'new'; openModeMenu: (kind: 'exit' | 'new', button: View | null) => void;
  compact: boolean; incognito?: boolean;
  browser: Browser; settingsOpen: boolean; openSettings: () => void; onLayout: (event: LayoutChangeEvent) => void;
  tabCount: number; newTab: () => void; manageTabs: () => void;
}) {
  const styles = useMappingBrowserStyles();
  const text = marketText(useLanguage());
  const color = useThemeColor();
  const [addressFocused, setAddressFocused] = useState(false);
  const badge = useRef<View>(null);
  const plus = useRef<View>(null);
  const address = <View style={!compact && styles.addressFrame}>
    <TextInput accessibilityLabel={t('client.portMappingEditing.accessAddress')}
      style={[styles.address, incognito && styles.privateAddress]}
      placeholder={text('market.browserSearchOrAddress')} placeholderTextColor={color('#718078', 'muted')}
      value={browser.address} onChangeText={browser.setAddress}
      selection={addressFocused ? undefined : ADDRESS_START} textAlign="left"
      onFocus={() => setAddressFocused(true)} onBlur={() => setAddressFocused(false)}
      onSubmitEditing={event => browser.submit(event.nativeEvent.text)}
      keyboardType="url" returnKeyType="go" autoCapitalize="none" autoCorrect={false} selectTextOnFocus />
    {incognito && <Pressable ref={badge} style={styles.addressIcon} accessibilityRole="button"
      accessibilityState={{ expanded: modeMenu === 'exit' }} hitSlop={{ left: 9, right: 10 }}
      onPress={() => openModeMenu('exit', badge.current)}
      accessibilityLabel={text('market.browserIncognito')}>
      <MaterialCommunityIcons name="incognito" size={18} color={color('#718078', 'muted')} />
    </Pressable>}
  </View>;
  const home = <ToolbarButton icon="home-outline" label={text('market.browserHome')} onPress={browser.home} />;
  const actions = <>
    <Pressable ref={plus} accessibilityRole="button" accessibilityLabel={text('market.browserNewTab')}
      accessibilityState={incognito ? { expanded: modeMenu === 'new' } : undefined}
      style={styles.icon} onPress={() => incognito ? openModeMenu('new', plus.current) : newTab()}><Ionicons name="add" size={24} color={color('#0b8065', 'accent')} /></Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={text('market.browserManageTabs', { count: tabCount })}
      style={styles.icon} onPress={manageTabs}><Text style={styles.tabCount}>{tabCount}</Text></Pressable>
    <ToolbarButton icon="settings-outline" label={t('client.app.settings')}
      expanded={settingsOpen} onPress={openSettings} />
  </>;
  return <View style={[styles.toolbar, compact && styles.compactToolbar]} onLayout={onLayout}>
    {compact ? <>
      {address}
      <View style={styles.compactToolbarActions}>{home}{actions}</View>
    </> : <>
      {home}
      {address}
      {actions}
    </>}
    <MappingPreviewActivity progress={browser.homeVisible || browser.resourceVisible ? null : browser.activity.progress} />
  </View>;
}
