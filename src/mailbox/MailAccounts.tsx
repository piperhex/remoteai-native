import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';
import { providerLabels, type MailAccount } from '../../vendor/shared/mailbox/client';
import { BottomSheet } from '../components/BottomSheet';
import { t } from '../i18n';
import { MailScroll } from './Controls';
import { MailProviderMark } from './MailAvatar';
import type { MailState } from './MailForms';
import { useMailStyles } from './styles';

export function AccountButton({ account, open, disabled }: {
  account: MailAccount; open: () => void; disabled: boolean;
}) {
  const styles = useMailStyles();
  return <Pressable accessibilityRole="button" accessibilityLabel={t('client.mail.accounts')} disabled={disabled}
    onPress={open} style={({ pressed }) => [styles.accountButton, pressed && styles.pressed]}>
    <MailProviderMark provider={account.provider} />
    <Ionicons name="chevron-down" size={14} color={styles.thumb.color} />
  </Pressable>;
}

export function MailAccounts({ state, close, add, remove }: {
  state: MailState; close: () => void; add: () => void; remove: () => void;
}) {
  const styles = useMailStyles();
  return <BottomSheet visible title={t('client.mail.accounts')} onClose={close} fullWidthContent>
    <MailScroll label={t('client.mail.accounts')}>{state.accounts.map(account => {
      const selected = account.id === state.accountId;
      return <Pressable key={account.id} accessibilityRole="radio" accessibilityLabel={account.email}
        accessibilityState={{ selected }} style={({ pressed }) => [
          styles.option, selected && styles.selected, pressed && styles.pressed,
        ]} onPress={() => { close(); if (!selected) void state.selectAccount(account.id); }}>
        <MailProviderMark provider={account.provider} />
        <View style={styles.optionMain}><Text style={styles.name}>{account.email}</Text>
          <Text style={styles.caption}>{t(providerLabels[account.provider])}</Text></View>
        {selected && <Ionicons name="checkmark-circle" size={20} color={styles.accent.color} />}
      </Pressable>;
    })}</MailScroll>
    <View style={styles.sheetActions}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.mail.addAccount')} onPress={add}
        style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
        <Ionicons name="add-circle-outline" size={21} color={styles.accent.color} />
        <Text style={[styles.label, styles.quietText]}>{t('client.mail.addAccount')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.mail.disconnect')} onPress={remove}
        style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
        <Ionicons name="remove-circle-outline" size={21} color={styles.dangerText.color} />
        <Text style={[styles.label, styles.dangerText]}>{t('client.mail.disconnect')}</Text>
      </Pressable>
    </View>
  </BottomSheet>;
}
