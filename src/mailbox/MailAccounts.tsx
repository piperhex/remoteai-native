import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { providerLabels, type MailAccount } from '../../vendor/shared/mailbox/client';
import { t } from '../i18n';
import { MailScroll } from './Controls';
import { AllAccountsMark, MailProviderMark } from './MailAvatar';
import type { MailState } from './MailForms';
import { useMailStyles } from './styles';

export function AccountButton({ account, open, expanded }: {
  account?: MailAccount; open: () => void; expanded: boolean;
}) {
  const styles = useMailStyles();
  const title = account?.email ?? t('client.mail.allAccounts');
  return <Pressable accessibilityRole="button" accessibilityLabel={[title, t('client.mail.accounts')].join(', ')}
    accessibilityState={{ expanded }}
    onPress={open} style={({ pressed }) => [styles.accountChoice, pressed && styles.pressed]}>
    <Text numberOfLines={1} ellipsizeMode="tail" style={styles.title}>{title}</Text>
    <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={styles.thumb.color} />
  </Pressable>;
}

export function MailAccountRows({ accounts, selectedId, select, remove }: {
  accounts: MailAccount[]; selectedId: string; select: (id: string) => void; remove?: () => void;
}) {
  const styles = useMailStyles();
  return accounts.map(account => {
    const selected = account.id === selectedId;
    const choice = <Pressable key={account.id} accessibilityRole="radio" accessibilityLabel={account.email}
      accessibilityState={{ checked: selected }} style={({ pressed }) => [
        selected && remove && styles.optionMain,
        styles.option, selected && styles.selected, pressed && styles.pressed,
      ]} onPress={() => select(account.id)}>
      <MailProviderMark provider={account.provider} />
      <View style={styles.optionMain}><Text style={styles.name}>{account.email}</Text>
        <Text style={styles.caption}>{t(providerLabels[account.provider])}</Text></View>
      {selected && <Ionicons name="checkmark-circle" size={20} color={styles.accent.color} />}
    </Pressable>;
    if (!selected || !remove) return choice;
    return <View key={account.id} style={[styles.selectedAccountRow, styles.selected]}>
      {choice}
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.mail.disconnect')} onPress={remove}
        style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
        <Ionicons name="remove-circle-outline" size={19} color={styles.thumb.color} />
      </Pressable>
    </View>;
  });
}

export function MailAccounts({ state, top, close, add, remove, settings }: {
  state: MailState; top: number; close: () => void; add: () => void; remove: () => void; settings: () => void;
}) {
  const styles = useMailStyles();
  return <View style={[styles.accountOverlay, { paddingTop: top + 4 }]}
    accessibilityViewIsModal onAccessibilityEscape={close}>
    <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={close} />
    <View style={styles.accountMenu}>
      <MailScroll label={t('client.mail.accounts')}>
        {state.accounts.length > 1 && <Pressable accessibilityRole="radio"
          accessibilityLabel={t('client.mail.allAccounts')} accessibilityState={{ checked: state.allInboxes }}
          style={({ pressed }) => [styles.option,
            state.allInboxes && styles.selected, pressed && styles.pressed]}
          onPress={() => { close(); if (!state.allInboxes) void state.selectAllInboxes(); }}>
          <AllAccountsMark /><Text style={[styles.name, styles.optionMain]}>{t('client.mail.allAccounts')}</Text>
          {state.allInboxes && <Ionicons name="checkmark-circle" size={20} color={styles.accent.color} />}
        </Pressable>}
        <MailAccountRows accounts={state.accounts} selectedId={state.accountId} remove={remove} select={id => {
          close(); if (id !== state.accountId) void state.selectAccount(id);
        }} />
      </MailScroll>
      <View style={styles.addAccountFooter}>
        {!state.allInboxes && state.features.markAllRead && state.folderId.toUpperCase() === 'INBOX' &&
          <Pressable accessibilityRole="button" accessibilityLabel={t('client.mail.markAllRead')}
            disabled={state.changingAccount} onPress={() => { close(); void state.markAllRead(); }}
            style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
            <Ionicons name="mail-open-outline" size={21} color={styles.accent.color} />
            <Text style={[styles.label, styles.quietText]}>{t('client.mail.markAllRead')}</Text>
          </Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel={t('client.mail.addAccount')} onPress={add}
          style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
          <Ionicons name="add-circle-outline" size={21} color={styles.accent.color} />
          <Text style={[styles.label, styles.quietText]}>{t('client.mail.addAccount')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('client.app.settings')} onPress={settings}
          style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
          <Ionicons name="settings-outline" size={21} color={styles.accent.color} />
          <Text style={[styles.label, styles.quietText]}>{t('client.app.settings')}</Text>
        </Pressable>
      </View>
    </View>
  </View>;
}
