import { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { replySubject } from '../../vendor/shared/mailbox/client';
import type { MailboxSession } from '../../vendor/shared/mailbox/useMailboxSession';
import { useMailbox } from '../../vendor/shared/mailbox/useMailbox';
import { BottomSheet } from '../components/BottomSheet';
import { useNativeBrowser } from '../browser/context';
import { t, useLanguage } from '../i18n';
import type { AuthSession } from '../types';
import { MailButton, MailIcon } from './Controls';
import { ConnectMail } from './MailForms';
import { ReadMail } from './ReadMail';
import { ComposeMail, type Draft } from './MailLetter';
import { AccountButton, MailAccounts } from './MailAccounts';
import { MailRefreshSettings } from './MailRefreshSettings';
import { MailFolderChoice } from './MailFolderChoice';
import { EmptyMailbox, MailList, MailListPlaceholder } from './MailMessages';
import { useMailStyles } from './styles';

export function MailboxPage({ session, client, onBack, active = true }: {
  session: AuthSession; client: MailboxSession; onBack: () => void; active?: boolean;
}) {
  useLanguage();
  const styles = useMailStyles();
  const browser = useNativeBrowser();
  const state = useMailbox(client, async url => browser.openTab(url), undefined, active);
  const [connecting, setConnecting] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [sent, setSent] = useState(false);
  const readerLoading = !!state.openingKey && !state.message;
  const home = !connecting && !draft && !state.message && !readerLoading;
  const account = state.accounts.find(item => item.id === state.accountId);
  const source = state.allInboxes && state.message
    ? state.accounts.find(item => item.id === state.message?.accountId)?.email : undefined;
  const add = () => { state.cancelOpen(); setAccountsOpen(false); state.clearError(); setSent(false); setConnecting(true); };
  const back = () => {
    if (accountsOpen) { setAccountsOpen(false); return; }
    if (settingsOpen) { setSettingsOpen(false); return; }
    if (home) { onBack(); return; }
    if (connecting && state.changingAccount) return;
    if (!state.showingCached || !state.message || draft || connecting) state.clearError();
    if (connecting) { state.cancelOAuth(); setConnecting(false); }
    else if (draft) setDraft(null);
    else state.closeMessage();
  };
  useEffect(() => {
    if (!active) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => listener.remove();
  });
  const reply = () => {
    const message = state.message;
    if (!message) return;
    state.cancelOpen();
    setSent(false);
    setDraft({ accountId: message.accountId, to: message.replyTo || message.from,
      subject: replySubject(message.subject), body: '',
      inReplyTo: message.internetMessageId });
  };
  const compose = () => {
    const accountId = state.accountId || state.accounts[0]?.id;
    if (!accountId) return;
    state.cancelOpen();
    setSent(false);
    setDraft({ accountId, chooseSender: state.allInboxes && state.accounts.length > 1, to: '', subject: '', body: '' });
  };
  const title = connecting ? 'client.mail.addAccount' : 'client.mail.title';
  const readingCached = state.showingCached && !!state.message && !draft && !connecting;
  const loading = home && (state.busy && !state.loadingMore)
    || connecting && state.changingAccount || !!draft && state.sending;
  const refreshLoading = loading && home && state.accounts.length > 0;
  return <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    {!draft && <View style={styles.header} onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}>
      <MailIcon label={t(home ? 'client.discovery.back' : 'client.mail.back')}
        icon="chevron-back" action={back} disabled={connecting && state.changingAccount} />
      {home && account && !state.allInboxes
        ? <MailFolderChoice email={account.email} state={state} navigated={() => setSent(false)} />
        : <Text accessibilityRole="header" numberOfLines={2} style={[styles.title, styles.optionMain]}>
          {t(home && state.allInboxes ? 'client.mail.allAccounts' : title)}
        </Text>}
      {home && (account || state.allInboxes) && <AccountButton account={account} expanded={accountsOpen}
        open={() => { state.cancelOpen(); setSent(false); setAccountsOpen(value => !value); }} />}
    </View>}
    {loading && !refreshLoading && <ActivityIndicator color={styles.accent.color}
      accessibilityLabel={t('client.projectBrowser.loading')} />}
    {!!state.error && (!readingCached || state.error === 'client.mail.signIn') && <View style={[styles.notice, styles.error]}>
      <Ionicons name="alert-circle-outline" size={18} color={styles.dangerText.color} />
      <Text accessibilityRole="alert" style={[styles.muted, styles.dangerText]}>
        {t(state.showingCached && home && state.error !== 'client.mail.signIn'
          ? 'client.mail.showingCached' : state.error)}</Text></View>}
    {sent && home && <View style={[styles.notice, styles.success]}>
      <Ionicons name="checkmark-circle-outline" size={18} color={styles.accent.color} />
      <Text accessibilityLiveRegion="polite" style={[styles.muted, styles.quietText]}>
        {t('client.mail.sent')}</Text></View>}
    <View style={styles.listViewport} accessibilityElementsHidden={accountsOpen}
      importantForAccessibility={accountsOpen ? 'no-hide-descendants' : 'auto'}>
      {!!state.accounts.length && <View style={home ? styles.listViewport : styles.hiddenList}
        pointerEvents={home ? 'auto' : 'none'} accessibilityElementsHidden={!home}
        importantForAccessibility={home ? 'auto' : 'no-hide-descendants'}>
        <MailList state={state} active={home && active && !accountsOpen && !settingsOpen && !removing}
          refreshLoading={refreshLoading}
          navigated={() => setSent(false)} compose={compose} />
      </View>}
      {connecting && <ConnectMail state={state} done={() => setConnecting(false)} />}
      {draft && <ComposeMail initial={draft} state={state} back={back} sent={() => {
        setDraft(null); state.closeMessage(); setSent(true); void state.refreshMessages();
      }} />}
      {!connecting && !draft && readerLoading && <ActivityIndicator style={styles.listViewport}
        accessibilityRole="progressbar" accessibilityLabel={t('client.projectBrowser.loading')} color={styles.accent.color} />}
      {!connecting && !draft && state.message && <ReadMail item={state.message} source={source} reply={reply} session={session} />}
      {home && !state.accounts.length && !state.error && (state.busy || !state.catalogLoaded
        ? <MailListPlaceholder /> : <EmptyMailbox add={add} />)}
      {home && !state.accounts.length && !!state.error &&
        <MailButton label={t('client.mail.refresh')} action={state.refresh} />}
    </View>
    {accountsOpen && home && <MailAccounts state={state} top={headerHeight} close={() => setAccountsOpen(false)} add={add}
      settings={() => { setAccountsOpen(false); setSettingsOpen(true); }}
      remove={() => { setAccountsOpen(false); setRemoving(true); }} />}
    {settingsOpen && <MailRefreshSettings interval={state.interval} close={() => setSettingsOpen(false)} />}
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
