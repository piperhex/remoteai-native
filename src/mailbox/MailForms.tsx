import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { isOAuthProvider, providerLabels, type MailProvider } from '../../vendor/shared/mailbox/client';
import type { useMailbox } from '../../vendor/shared/mailbox/useMailbox';
import { t } from '../i18n';
import { MailButton, MailChoice, MailField, MailScroll } from './Controls';
import { useMailStyles } from './styles';

export type MailState = ReturnType<typeof useMailbox>;
export interface Draft { to: string; subject: string; body: string; inReplyTo?: string }

export function ConnectMail({ state, done }: { state: MailState; done: () => void }) {
  const styles = useMailStyles();
  const [choice, choose] = useState<MailProvider>();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [reopenFailed, setReopenFailed] = useState(false);
  const provider = choice ?? state.providers[0];
  const oauth = !!provider && isOAuthProvider(provider);
  const ready = !!provider && !!email.trim() && ((oauth && !state.oauthPending) || !!code.trim());
  const submit = async () => {
    if (!provider || !ready || state.busy) return;
    const connected = state.oauthPending ? await state.finishOAuth(code.trim())
      : await state.connect(provider, email.trim(), code);
    if (connected) done();
  };
  const action = state.oauthPending ? 'client.mail.finishConnection'
    : oauth ? 'client.mail.continueConnection' : 'client.mail.connect';
  return <MailScroll label={t('client.mail.addAccount')}><View style={styles.form}>
    <View style={styles.field}><Text style={styles.label}>{t('client.mail.chooseProvider')}</Text>
      <MailChoice label={t('client.mail.chooseProvider')} value={provider} disabled={state.busy || state.oauthPending}
        items={state.providers.map(id => ({ id, name: t(providerLabels[id]) }))}
        change={id => { choose(id); setCode(''); state.clearError(); }} />
    </View>
    <MailField label={t('client.mail.email')} value={email} onChangeText={setEmail} keyboardType="email-address"
      autoComplete="email" autoCorrect={false} editable={!state.busy && !state.oauthPending} />
    {state.oauthPending && <>
      <MailField label={t('client.mail.confirmationCode')} value={code} onChangeText={setCode}
        autoCorrect={false} autoComplete="one-time-code" editable={!state.busy} />
      <Text style={styles.text}>{t('client.mail.awaitingAuthorization')}</Text>
      <MailButton label={t('client.mail.continueConnection')} disabled={state.busy} action={() => {
        setReopenFailed(false);
        void Linking.openURL(state.authorizationUrl).catch(() => setReopenFailed(true));
      }} />
      {reopenFailed && <Text accessibilityRole="alert" style={styles.error}>{t('client.mail.failed')}</Text>}
    </>}
    {provider && !oauth && <>
      <MailField label={t('client.mail.authorizationCode')} value={code} onChangeText={setCode}
        autoCorrect={false} autoComplete="off" secureTextEntry editable={!state.busy} />
      <Text style={styles.muted}>{t('client.mail.authorizationHelp')}</Text>
    </>}
    <Text style={styles.muted}>{t('client.mail.credentialPrivacy')}</Text>
    {provider ? <MailButton label={t(action)} action={() => void submit()} disabled={state.busy || !ready} />
      : <Text style={styles.muted}>{t('client.mail.noProviders')}</Text>}
  </View></MailScroll>;
}

export function ComposeMail({ initial, state, sent }: { initial: Draft; state: MailState; sent: () => void }) {
  const styles = useMailStyles();
  const [draft, setDraft] = useState(initial);
  const field = (key: keyof Draft) => (value: string) => setDraft(current => ({ ...current, [key]: value }));
  const ready = !!draft.to.trim() && !!draft.body.trim();
  const submit = async () => {
    if (ready && !state.busy && await state.send(draft.to.trim(), draft.subject, draft.body, draft.inReplyTo)) sent();
  };
  return <MailScroll label={t('client.mail.compose')}><View style={styles.form}>
    <MailField label={t('client.mail.to')} value={draft.to} onChangeText={field('to')} autoCorrect={false}
      keyboardType="email-address" editable={!state.busy} />
    <MailField label={t('client.mail.subject')} value={draft.subject} onChangeText={field('subject')}
      autoCapitalize="sentences" editable={!state.busy} />
    <MailField label={t('client.mail.body')} value={draft.body} onChangeText={field('body')}
      autoCapitalize="sentences" multiline editable={!state.busy} />
    <MailButton label={t('client.mail.send')} action={() => void submit()} disabled={state.busy || !ready} />
  </View></MailScroll>;
}
