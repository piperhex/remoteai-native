import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { useLanguage } from '../i18n';
import { marketText } from '../../vendor/shared/provider-market/i18n';
import { useBrowserData } from '../../vendor/shared/browser/data/context';
import { matchingPasswords, type PasswordFocus } from '../../vendor/shared/browser/data/passwordFocus';
import type { Login } from '../../vendor/shared/browser/data/model';
import { NativeVaultUnlock } from './BrowserPasswords';
import { useDataStyles } from './dataStyles';

export function NativePasswordSuggestions({ focus, fill, close, manage }: {
  focus: PasswordFocus; fill: (login: Login, focusId?: string) => Promise<void>; close: () => void; manage: () => void;
}) {
  const text = marketText(useLanguage()), styles = useDataStyles(), { passwords } = useBrowserData();
  const [busy, setBusy] = useState(false), [error, setError] = useState(false);
  const entries = matchingPasswords(passwords.entries, focus);
  const label = text('market.browserPasswordChoose');
  return <BottomSheet visible hideHeader fullWidthContent title={label} onClose={close} maxWidth={400}>
    <IndicatorScrollView label={label} thumbColor={styles.secondary.color}>
      {!passwords.unlocked ? <View style={styles.suggestionInset}><NativeVaultUnlock /></View> : <View>
        {!entries.length && <Text style={[styles.secondary, styles.suggestionInset]}>
          {text('market.browserPasswordEmpty')}</Text>}
        {entries.map(entry => <Pressable key={entry.id} accessibilityRole="button" disabled={busy}
          accessibilityLabel={entry.username || text('market.browserPasswordUsername')}
          style={({ pressed }) => [styles.suggestionRow, (pressed || busy) && styles.disabled]} onPress={() => {
            if (busy) return;
            setBusy(true); setError(false);
            void fill(entry, focus.id).then(close).catch(() => setError(true)).finally(() => setBusy(false));
          }}>
          <Ionicons name="globe-outline" size={18} color={styles.secondary.color} />
          <View style={styles.details}><Text style={styles.title}>
            {entry.username || text('market.browserPasswordUsername')}</Text>
          <Text style={styles.secondary} accessibilityElementsHidden>••••••••</Text></View>
        </Pressable>)}
      </View>}
      {error && <Text style={[styles.suggestionInset, styles.error]} accessibilityRole="alert">
        {text('market.browserPasswordFillFailed')}</Text>}
    </IndicatorScrollView>
    <Pressable accessibilityRole="button" disabled={busy} onPress={manage}
      accessibilityLabel={text('market.browserPasswords')}
      style={({ pressed }) => [styles.suggestionRow, styles.suggestionFooter, (pressed || busy) && styles.disabled]}>
      <Ionicons name="key-outline" size={18} color={styles.link.color} />
      <Text style={styles.link}>{text('market.browserPasswords')}</Text>
    </Pressable>
  </BottomSheet>;
}
