import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Linking, Platform, Text, View } from 'react-native';
import { replySubject } from '../../vendor/shared/mailbox/client';
import { useMailbox } from '../../vendor/shared/mailbox/useMailbox';
import { BottomSheet } from '../components/BottomSheet';
import { t, useLanguage } from '../i18n';
import type { AuthSession } from '../types';
import { MailButton, MailIcon } from './Controls';
import { ComposeMail, ConnectMail, type Draft } from './MailForms';
import { EmptyMailbox, MailList, ReadMail } from './MailMessages';
import { useMailStyles } from './styles';
import { createNativeMailbox } from './transport';

const emptyDraft: Draft = { to: '', subject: '', body: '' };
const openProvider = (url: string) => Linking.openURL(url);

export function MailboxPage({ session, onBack }: { session: AuthSession; onBack: () => void }) {
  useLanguage();
  const styles = useMailStyles();
  const client = useMemo(() => createNativeMailbox(session), [session]);
  const state = useMailbox(client, openProvider);
  const [connecting, setConnecting] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState(false);
  const [sent, setSent] = useState(false);
  const home = !connecting && !draft && !state.message;
  const add = () => { state.clearError(); setSent(false); setConnecting(true); };
  const back = () => {
    if (home) { onBack(); return; }
    if (state.busy) return;
    state.clearError();
    if (connecting) { state.cancelOAuth(); setConnecting(false); }
    else if (draft) setDraft(null);
    else state.closeMessage();
  };
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => listener.remove();
  });
  const reply = () => {
    const message = state.message;
    if (!message) return;
    setSent(false);
    setDraft({ to: message.replyTo || message.from, subject: replySubject(message.subject), body: '',
      inReplyTo: message.internetMessageId });
  };
  const title = connecting ? 'client.mail.addAccount' : draft ? 'client.mail.compose' : 'client.mail.title';
  return <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={styles.header}>
      <View style={styles.side}><MailIcon label={t(home ? 'client.discovery.back' : 'client.mail.back')}
        icon="chevron-back" action={back} disabled={!home && state.busy} /></View>
      <Text accessibilityRole="header" style={styles.title}>{t(title)}</Text>
      <View style={styles.side}>{home && !!state.accounts.length && <MailIcon icon="add-outline"
        label={t('client.mail.addAccount')} action={add} disabled={state.busy} />}</View>
    </View>
    {state.busy && <ActivityIndicator color={styles.accent.color}
      accessibilityLabel={t('client.projectBrowser.loading')} />}
    {!!state.error && <Text accessibilityRole="alert" style={styles.error}>{t(state.error)}</Text>}
    {sent && home && <Text accessibilityLiveRegion="polite" style={styles.success}>{t('client.mail.sent')}</Text>}
    {connecting && <ConnectMail state={state} done={() => setConnecting(false)} />}
    {draft && <ComposeMail initial={draft} state={state} sent={() => {
      setDraft(null); state.closeMessage(); setSent(true); void state.refresh();
    }} />}
    {!connecting && !draft && state.message && <ReadMail state={state} reply={reply} />}
    {home && !!state.accounts.length && <MailList state={state} disconnect={() => setRemoving(true)}
      compose={() => { setSent(false); setDraft(emptyDraft); }} />}
    {home && !state.accounts.length && !state.busy && !state.error && <EmptyMailbox add={add} />}
    {home && !state.accounts.length && !!state.error &&
      <MailButton label={t('client.mail.refresh')} action={state.refresh} />}
    {removing && <BottomSheet visible title={t('client.mail.disconnect')} maxWidth={400}
      subtitle={t('client.mail.confirmDisconnect')} onClose={() => setRemoving(false)}
      actions={[
        { label: t('client.mail.cancel'), onPress: () => setRemoving(false) },
        { label: t('client.mail.disconnect'), tone: 'danger', onPress: () => {
          setRemoving(false); setSent(false); void state.disconnect();
        } },
      ]} />}
  </KeyboardAvoidingView>;
}
