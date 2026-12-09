import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { mailSender } from '../../vendor/shared/mailbox/presentation';
import type { MailMessage } from '../../vendor/shared/mailbox/client';
import { t } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { MailButton, MailScroll } from './Controls';
import { MailAvatar, MailProviderMark } from './MailAvatar';
import type { MailState } from './MailForms';
import { mailDate } from './MailMessages';
import { useMailStyles } from './styles';

export interface Draft { to: string; subject: string; body: string; inReplyTo?: string }

export function ReadMail({ item, reply }: { item: MailMessage; reply: () => void }) {
  const styles = useMailStyles();
  const paper = useLetterStyles();
  const sender = mailSender(item.from);
  const title = item.subject || t('client.mail.noSubject');
  return <MailScroll label={title}><View style={paper.letter}>
    <Text selectable accessibilityRole="header" style={paper.subject}>{title}</Text>
    <View style={paper.sender}>
      <MailAvatar initial={sender.initial} tone={sender.tone} />
      <View style={styles.optionMain}><Text selectable style={styles.name}>{sender.name}</Text>
        {!!sender.address && sender.address !== sender.name &&
          <Text selectable style={styles.caption}>{sender.address}</Text>}
        {!!item.date && <Text style={styles.caption}>{mailDate(item.date, true)}</Text>}
      </View>
    </View>
    <Text selectable style={paper.prose}>{item.body}</Text>
    {item.truncated && <Text style={styles.muted}>{t('client.mail.truncated')}</Text>}
    <View style={paper.footer}>
      <MailButton label={t('client.mail.reply')} quiet icon="arrow-undo-outline" action={reply} /></View>
  </View></MailScroll>;
}

export function ComposeMail({ initial, state, sent }: { initial: Draft; state: MailState; sent: () => void }) {
  const styles = useMailStyles();
  const paper = useLetterStyles();
  const [draft, setDraft] = useState(initial);
  const account = state.accounts.find(item => item.id === state.accountId);
  const field = (key: 'to' | 'subject' | 'body') => (value: string) =>
    setDraft(current => ({ ...current, [key]: value }));
  const ready = !!draft.to.trim() && !!draft.body.trim();
  const submit = async () => {
    if (ready && !state.busy && await state.send(draft.to.trim(), draft.subject, draft.body, draft.inReplyTo)) sent();
  };
  return <MailScroll label={t('client.mail.compose')}><View style={paper.letter}>
    {account && <View style={paper.fromAccount}><MailProviderMark provider={account.provider} />
      <Text selectable style={[styles.label, styles.optionMain]}>{account.email}</Text></View>}
    <View style={paper.recipient}><Text style={styles.label}>{t('client.mail.to')}</Text>
      <TextInput accessibilityLabel={t('client.mail.to')} value={draft.to} onChangeText={field('to')}
        autoCorrect={false} keyboardType="email-address" autoComplete="email"
        autoCapitalize="none" editable={!state.busy}
        style={paper.inlineInput} /></View>
    <TextInput accessibilityLabel={t('client.mail.subject')} value={draft.subject} onChangeText={field('subject')}
      placeholder={t('client.mail.subject')} placeholderTextColor={styles.thumb.color} autoCapitalize="sentences"
      editable={!state.busy} style={paper.subjectInput} />
    <TextInput accessibilityLabel={t('client.mail.body')} value={draft.body} onChangeText={field('body')}
      placeholder={t('client.mail.body')} placeholderTextColor={styles.thumb.color}
      autoCapitalize="sentences" editable={!state.busy} multiline style={paper.bodyInput} />
    <View style={paper.send}><MailButton label={t('client.mail.send')} icon="paper-plane-outline"
      style={paper.sendButton} disabled={!ready || state.busy} action={() => void submit()} /></View>
  </View></MailScroll>;
}

const useLetterStyles = createThemedStyles(color => {
  const borderColor = color('#dce6e0', 'border');
  const ink = color('#192d29', 'ink');
  return {
    letter: { paddingHorizontal: 21, paddingVertical: 18, gap: 12 },
    subject: { ...textMetrics(25, 34), fontWeight: '700', color: ink },
    sender: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor, paddingVertical: 13 },
    prose: { ...textMetrics(16, 27), color: ink, paddingVertical: 9 },
    footer: { paddingVertical: 9, alignItems: 'flex-start' },
    fromAccount: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 12,
      borderBottomWidth: StyleSheet.hairlineWidth, borderColor },
    recipient: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor, paddingBottom: 5 },
    inlineInput: { ...textMetrics(16, 23), minHeight: 46, flex: 1, minWidth: 0, color: ink },
    subjectInput: { ...textMetrics(21, 29), minHeight: 54, fontWeight: '600', color: ink,
      borderBottomWidth: StyleSheet.hairlineWidth, borderColor },
    bodyInput: { ...textMetrics(16, 26), minHeight: 220, color: ink, textAlignVertical: 'top' },
    send: { paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderColor },
    sendButton: { alignSelf: 'flex-end' },
  };
});
