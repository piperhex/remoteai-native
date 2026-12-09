import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';
import { getLocale, t } from '../i18n';
import { MailButton, MailChoice, MailIcon, MailScroll } from './Controls';
import type { MailState } from './MailForms';
import { useMailStyles } from './styles';

function mailDate(raw: string) {
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString(getLocale(), {
    year: 'numeric', month: 'short', day: 'numeric',
  }) : '';
}

export function EmptyMailbox({ add }: { add: () => void }) {
  const styles = useMailStyles();
  return <MailScroll label={t('client.mail.title')}><View style={styles.empty}>
    <View style={styles.emblem}><Ionicons name="file-tray-outline" size={36} color={styles.accent.color} /></View>
    <Text style={[styles.name, styles.centerText]}>{t('client.mail.emptyTitle')}</Text>
    <Text style={[styles.muted, styles.centerText]}>{t('client.mail.emptyHint')}</Text>
    <View><MailButton label={t('client.mail.addAccount')} action={add} /></View>
  </View></MailScroll>;
}

export function MailList({ state, compose, disconnect }: {
  state: MailState; compose: () => void; disconnect: () => void;
}) {
  const styles = useMailStyles();
  return <>
    <View style={styles.toolbar}>
      <MailChoice label={t('client.mail.accounts')} value={state.accountId} change={state.selectAccount}
        items={state.accounts.map(({ id, email }) => ({ id, name: email }))} disabled={state.busy} />
      <MailIcon label={t('client.mail.disconnect')} icon="log-out-outline" action={disconnect} disabled={state.busy} />
    </View>
    <View style={styles.toolbar}>
      <MailChoice label={t('client.mail.folders')} value={state.folderId} change={state.selectFolder}
        items={state.folders} disabled={state.busy} />
      <MailIcon label={t('client.mail.refresh')} icon="refresh-outline" action={state.refresh} disabled={state.busy} />
      <MailButton label={t('client.mail.compose')} action={compose} disabled={state.busy} />
    </View>
    <MailScroll key={state.accountId + '/' + state.folderId} label={t('client.mail.title')}>
      {state.messages.map(item => <Pressable key={item.id} accessibilityRole="button" disabled={state.busy}
        onPress={() => void state.openMessage(item.id)}
        style={({ pressed }) => [styles.messageRow, pressed && styles.pressed]}>
        <View accessibilityLabel={item.unread ? t('client.mail.unread') : undefined}
          style={[styles.dot, item.unread && styles.unread]} />
        <View style={styles.summary}>
          <Text numberOfLines={1} style={item.unread ? styles.name : styles.text}>{item.from}</Text>
          <Text numberOfLines={1} style={styles.text}>{item.subject || t('client.mail.noSubject')}</Text>
        </View>
        <Text style={styles.muted}>{mailDate(item.date)}</Text>
      </Pressable>)}
      {!state.messages.length && !state.busy && !state.error && <View style={styles.empty}>
        <Text style={styles.muted}>{t('client.mail.empty')}</Text>
      </View>}
      {!!state.next && <MailButton label={t('client.mail.more')} action={state.more} disabled={state.busy} />}
    </MailScroll>
  </>;
}

export function ReadMail({ state, reply }: { state: MailState; reply: () => void }) {
  const styles = useMailStyles();
  const item = state.message;
  if (!item) return null;
  return <>
    <MailScroll label={item.subject || t('client.mail.noSubject')}><View style={styles.reading}>
      <Text selectable accessibilityRole="header" style={styles.readerTitle}>
        {item.subject || t('client.mail.noSubject')}
      </Text>
      <View style={styles.metadata}><Text selectable style={styles.name}>{item.from}</Text>
        <Text style={styles.muted}>{mailDate(item.date)}</Text></View>
      <Text selectable style={styles.text}>{item.body}</Text>
      {item.truncated && <Text style={styles.muted}>{t('client.mail.truncated')}</Text>}
      <MailButton label={t('client.mail.reply')} action={reply} disabled={state.busy} />
    </View></MailScroll>
  </>;
}
