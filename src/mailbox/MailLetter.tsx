import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { MailAccount } from '../../vendor/shared/mailbox/client';
import { readMailFiles } from './attachments';
import { MailDraftFiles, mailFileError, useDraftAttachments } from './MailDraftFiles';
import { BottomSheet } from '../components/BottomSheet';
import { t } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { MailIcon, MailScroll } from './Controls';
import { MailProviderMark } from './MailAvatar';
import { MailRecipientField } from './MailRecipientField';
import { MailRichContent } from './MailRichContent';
import { MailAccountRows } from './MailAccounts';
import type { MailState } from './MailForms';
import { useMailStyles } from './styles';

export interface Draft {
  accountId: string; chooseSender?: boolean; to: string; subject: string; body: string; html?: string; inReplyTo?: string;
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

export function ComposeMail({ initial, state, sent, back }: {
  initial: Draft; state: MailState; sent: () => void; back?: () => void;
}) {
  const styles = useMailStyles();
  const paper = useLetterStyles();
  const [draft, setDraft] = useState(initial);
  const [picking, setPicking] = useState(false);
  const attachments = useDraftAttachments();
  const { files } = attachments;
  const [preparing, setPreparing] = useState(false);
  const [fileError, setFileError] = useState('');
  const mounted = useRef(true);
  const sending = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const busy = preparing || attachments.choosing || state.sending;
  const account = state.accounts.find(item => item.id === draft.accountId);
  const field = (key: 'to' | 'subject' | 'body') => (value: string) =>
    setDraft(current => ({ ...current, [key]: value }));
  const ready = !!account && !!draft.to.trim() && (!!draft.body.trim() || files.length > 0);
  const submit = async () => {
    if (!ready || busy || state.sending || sending.current) return;
    sending.current = true; setPreparing(true); setFileError('');
    const { to, subject, body, html, inReplyTo } = draft;
    try {
      const attachments = files.length ? await readMailFiles(files) : undefined;
      if (mounted.current && await state.sendFrom(draft.accountId, { to: to.trim(), subject, body, html, inReplyTo, attachments })
        && mounted.current) sent();
    } catch (error) { if (mounted.current) setFileError(mailFileError(error)); }
    finally { sending.current = false; if (mounted.current) setPreparing(false); }
  };
  const notice = fileError || attachments.error;
  return <View style={styles.listViewport}>
    <View style={styles.header}>
      {back && <MailIcon label={t('client.mail.back')} icon="chevron-back" action={back} />}
      <Text accessibilityRole="header" numberOfLines={2} style={[styles.title, styles.optionMain]}>
        {t('client.mail.compose')}</Text>
      {state.features.attachments && <MailIcon label={t('client.mail.addAttachments')}
        icon="attach-outline" action={attachments.pick} disabled={busy} />}
      <MailIcon label={t('client.mail.send')} icon="paper-plane-outline" accent
        disabled={!ready || busy} action={() => void submit()} />
    </View>
    <View style={paper.fieldsViewport}><MailScroll label={t('client.mail.compose')}><View style={paper.fields}>
      {account && <SenderAccount account={account} change={draft.chooseSender && !busy
        ? () => setPicking(true) : undefined} />}
      <MailRecipientField value={draft.to} change={field('to')} disabled={busy} search={state.searchRecipients} />
      <TextInput accessibilityLabel={t('client.mail.subject')} value={draft.subject} onChangeText={field('subject')}
        placeholder={t('client.mail.subject')} placeholderTextColor={styles.thumb.color} autoCapitalize="sentences"
        editable={!busy} style={paper.subjectInput} />
      <MailDraftFiles files={files} remove={attachments.remove} busy={busy} />
      {!!notice && <Text accessibilityRole="alert" style={[styles.muted, styles.dangerText]}>{notice}</Text>}
    </View></MailScroll></View>
    {state.features.richText ? <MailRichContent editor={{ body: draft.body, html: draft.html, disabled: busy,
      change: (body, html) => setDraft(current => ({ ...current, body, html })) }} />
      : <TextInput accessibilityLabel={t('client.mail.body')} value={draft.body} onChangeText={field('body')}
      placeholder={t('client.mail.body')} placeholderTextColor={styles.thumb.color}
      autoCapitalize="sentences" editable={!busy} multiline scrollEnabled style={paper.bodyInput} />}
    {picking && <BottomSheet visible title={t('client.mail.fromAccount')} onClose={() => setPicking(false)}
      fullWidthContent><MailScroll label={t('client.mail.fromAccount')}>
        <MailAccountRows accounts={state.accounts} selectedId={draft.accountId} select={accountId => {
          setDraft(current => ({ ...current, accountId })); setPicking(false);
        }} /></MailScroll></BottomSheet>}
  </View>;
}

const useLetterStyles = createThemedStyles(color => {
  const borderColor = color('#dce6e0', 'border');
  const ink = color('#192d29', 'ink');
  return {
    fieldsViewport: { maxHeight: '55%' },
    fields: { paddingHorizontal: 21, paddingTop: 14, gap: 12 },
    fromAccount: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 12,
      borderBottomWidth: StyleSheet.hairlineWidth, borderColor },
    subjectInput: { ...textMetrics(21, 29), minHeight: 54, fontWeight: '600', color: ink,
      borderBottomWidth: StyleSheet.hairlineWidth, borderColor },
    bodyInput: { ...textMetrics(16, 26), flex: 1, paddingHorizontal: 21, paddingVertical: 12,
      color: ink, textAlignVertical: 'top' },
  };
});
