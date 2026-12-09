import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { mailSender } from '../../vendor/shared/mailbox/presentation';
import type { MailAccount, LocatedMailMessage } from '../../vendor/shared/mailbox/client';
import type { AuthSession } from '../types';
import { downloadMailAttachment, readMailFiles, type MailFile } from './attachments';
import { MailDraftFiles, mailFileError } from './MailDraftFiles';
import { BottomSheet } from '../components/BottomSheet';
import { t } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { MailButton, MailScroll } from './Controls';
import { MailAvatar, MailProviderMark } from './MailAvatar';
import { MailRichContent } from './MailRichContent';
import { MailAccountRows } from './MailAccounts';
import type { MailState } from './MailForms';
import { mailDate } from './MailMessages';
import { useMailStyles } from './styles';

export interface Draft {
  accountId: string; chooseSender?: boolean; to: string; subject: string; body: string; html?: string; inReplyTo?: string;
}

export function ReadMail({ item, source, reply, session }: {
  item: LocatedMailMessage; source?: string; reply: () => void; session: AuthSession;
}) {
  const styles = useMailStyles();
  const paper = useLetterStyles();
  const sender = mailSender(item.from);
  const title = item.subject || t('client.mail.noSubject');
  if (item.html || item.attachments?.length) return <MailRichContent key={item.key} reader={{ item, source, reply,
    download: file => downloadMailAttachment(session, item, file) }} />;
  return <MailScroll label={title}><View style={paper.letter}>
    <Text selectable accessibilityRole="header" style={paper.subject}>{title}</Text>
    <View style={paper.sender}>
      <MailAvatar initial={sender.initial} tone={sender.tone} />
      <View style={styles.optionMain}><Text selectable style={styles.name}>{sender.name}</Text>
        {!!sender.address && sender.address !== sender.name &&
          <Text selectable style={styles.caption}>{sender.address}</Text>}
        {!!item.date && <Text style={styles.caption}>{mailDate(item.date, true)}</Text>}
        {!!source && <Text selectable style={styles.caption}>{t('client.mail.sourceAccount', { email: source })}</Text>}
      </View>
    </View>
    <Text selectable style={paper.prose}>{item.body}</Text>
    {item.truncated && <Text style={styles.muted}>{t('client.mail.truncated')}</Text>}
    <View style={paper.footer}>
      <MailButton label={t('client.mail.reply')} quiet icon="arrow-undo-outline" action={reply} /></View>
  </View></MailScroll>;
}

function SenderAccount({ account, change }: { account: MailAccount; change?: () => void }) {
  const styles = useMailStyles();
  const paper = useLetterStyles();
  const contents = <><MailProviderMark provider={account.provider} />
    <Text selectable={!change} style={[styles.label, styles.optionMain]}>{account.email}</Text></>;
  if (!change) return <View style={paper.fromAccount}>{contents}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={t('client.mail.fromAccount') + ', ' + account.email}
    onPress={change} style={({ pressed }) => [paper.fromAccount, pressed && styles.pressed]}>
    {contents}<Ionicons name="chevron-down" size={17} color={styles.thumb.color} />
  </Pressable>;
}

export function ComposeMail({ initial, state, sent }: { initial: Draft; state: MailState; sent: () => void }) {
  const styles = useMailStyles();
  const paper = useLetterStyles();
  const [draft, setDraft] = useState(initial);
  const [picking, setPicking] = useState(false);
  const [files, setFiles] = useState<MailFile[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [fileError, setFileError] = useState('');
  const mounted = useRef(true);
  const sending = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const busy = state.busy || preparing || choosing;
  const account = state.accounts.find(item => item.id === draft.accountId);
  const field = (key: 'to' | 'subject' | 'body') => (value: string) =>
    setDraft(current => ({ ...current, [key]: value }));
  const ready = !!account && !!draft.to.trim() && (!!draft.body.trim() || files.length > 0);
  const submit = async () => {
    if (!ready || busy || sending.current) return;
    sending.current = true; setPreparing(true); setFileError('');
    const { to, subject, body, html, inReplyTo } = draft;
    try {
      const attachments = files.length ? await readMailFiles(files) : undefined;
      if (mounted.current && await state.sendFrom(draft.accountId, { to: to.trim(), subject, body, html, inReplyTo, attachments })
        && mounted.current) sent();
    } catch (error) { if (mounted.current) setFileError(mailFileError(error)); }
    finally { sending.current = false; if (mounted.current) setPreparing(false); }
  };
  const send = <MailButton label={t('client.mail.send')} icon="paper-plane-outline"
    style={paper.sendButton} disabled={!ready || busy} action={() => void submit()} />;
  return <MailScroll label={t('client.mail.compose')}><View style={paper.letter}>
    {account && <SenderAccount account={account} change={draft.chooseSender && !busy
      ? () => setPicking(true) : undefined} />}
    <View style={paper.recipient}><Text style={styles.label}>{t('client.mail.to')}</Text>
      <TextInput accessibilityLabel={t('client.mail.to')} value={draft.to} onChangeText={field('to')}
        autoCorrect={false} keyboardType="email-address" autoComplete="email"
        autoCapitalize="none" editable={!busy}
        style={paper.inlineInput} /></View>
    <TextInput accessibilityLabel={t('client.mail.subject')} value={draft.subject} onChangeText={field('subject')}
      placeholder={t('client.mail.subject')} placeholderTextColor={styles.thumb.color} autoCapitalize="sentences"
      editable={!busy} style={paper.subjectInput} />
    {state.features.richText ? <MailRichContent editor={{ body: draft.body, html: draft.html, disabled: busy,
      change: (body, html) => setDraft(current => ({ ...current, body, html })) }} />
      : <TextInput accessibilityLabel={t('client.mail.body')} value={draft.body} onChangeText={field('body')}
      placeholder={t('client.mail.body')} placeholderTextColor={styles.thumb.color}
      autoCapitalize="sentences" editable={!busy} multiline style={paper.bodyInput} />}
    {!!fileError && <Text accessibilityRole="alert" style={[styles.muted, styles.dangerText]}>{fileError}</Text>}
    {state.features.attachments
      ? <MailDraftFiles files={files} change={setFiles} busy={busy} setPicking={setChoosing} send={send} />
      : <View style={paper.send}>{send}</View>}
    {picking && <BottomSheet visible title={t('client.mail.fromAccount')} onClose={() => setPicking(false)}
      fullWidthContent><MailScroll label={t('client.mail.fromAccount')}>
        <MailAccountRows accounts={state.accounts} selectedId={draft.accountId} select={accountId => {
          setDraft(current => ({ ...current, accountId })); setPicking(false);
        }} /></MailScroll></BottomSheet>}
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
