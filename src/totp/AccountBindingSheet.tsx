import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';
import { useAccountBinding, type BindingPrompt } from '../../vendor/shared/totp/useAccountBinding';
import { maskEmail } from '../accounts/formatters';
import { fetchAccountDetails, updateAccountDetails } from '../api/client';
import { Toast } from '../components/AppToast';
import { BottomSheet } from '../components/BottomSheet';
import { t, useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import type { AccountSummary, AuthSession } from '../types';
import type { TotpManagerState } from './types';

export function useNativeAccountBinding(session: AuthSession | null, manager: TotpManagerState,
  accounts: AccountSummary[], onUpdated: (account: AccountSummary) => void) {
  return useAccountBinding({
    scope: JSON.stringify([session?.baseUrl, session?.email]),
    entries: session && manager.initialized ? manager.entries : [],
    accounts,
    updateEntry: manager.updateEntry,
    refresh: async id => session && fetchAccountDetails(session, id),
    save: async (id, details) => {
      if (!session) return false;
      const saved = await updateAccountDetails(session, id, details);
      if (saved.id !== id || saved.privateDetails?.totpSecret !== details.privateDetails.totpSecret) return false;
      onUpdated(saved);
      return true;
    },
    onLinked: () => Toast.success(t('client.totpBinding.saved')),
  });
}

export function AccountBindingSheet({ prompt }: { prompt: BindingPrompt }) {
  const styles = useStyles();
  const color = useThemeColor();
  useLanguage();
  const [revealed, setRevealed] = useState(false);
  const email = revealed ? prompt.email : maskEmail(prompt.email);
  return <BottomSheet visible maxWidth={400} title={t('client.totpBinding.title')}
    onClose={prompt.keepSeparate} dismissible={false} actions={[
      { label: t('client.totpBinding.keep'), disabled: prompt.busy, onPress: prompt.keepSeparate },
      { label: t('client.totpBinding.confirm'), tone: 'primary', loading: prompt.busy, onPress: prompt.confirm },
    ]}>
    <View style={styles.row}>
      <Text style={styles.message}>{t('client.totpBinding.message', { email })}</Text>
      <Pressable accessibilityRole="button" style={styles.reveal} onPress={() => setRevealed(!revealed)}
        accessibilityLabel={t(revealed ? 'client.accounts.hideAccountEmails' : 'client.accounts.showAccountEmails')}>
        <Ionicons size={18} name={revealed ? 'eye-off-outline' : 'eye-outline'} color={color('#008956', 'accent')} />
      </Pressable>
    </View>
    {prompt.failed && <Text accessibilityRole="alert" style={styles.error}>{t('client.totpBinding.failed')}</Text>}
  </BottomSheet>;
}

const useStyles = createThemedStyles(color => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  message: { ...textMetrics(15, 22), flex: 1, color: color('#13231c', 'ink') },
  reveal: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  error: { ...textMetrics(13, 18), color: color('#bd3c35', 'danger'), marginBottom: 8 },
}));
