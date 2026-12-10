import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  DEFAULT_MAIL_SERVERS, isValidGmailAppPassword, isValidMailServers, mailCredentialGuides, providerLabels,
  type MailAuthMethod, type MailProvider, type MailServerSettings,
} from '../../vendor/shared/mailbox/client';
import type { useMailbox } from '../../vendor/shared/mailbox/useMailbox';
import { t } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { MailButton, MailField, MailScroll } from './Controls';
import { MailProviderMark } from './MailAvatar';
import { MailServerFields } from './MailServerFields';
import { useMailStyles } from './styles';

export type MailState = ReturnType<typeof useMailbox>;

function ProviderChoices({ providers, value, change, disabled }: {
  providers: MailProvider[]; value?: MailProvider; change: (provider: MailProvider) => void; disabled: boolean;
}) {
  const styles = useMailStyles();
  const choices = useProviderStyles();
  return <View style={styles.group}><Text style={styles.label}>{t('client.mail.chooseProvider')}</Text>
    <View style={choices.grid}>{providers.map(id => {
      const selected = id === value;
      const label = t(providerLabels[id]);
      return <Pressable key={id} accessibilityRole="radio" accessibilityState={{ selected, disabled }}
        accessibilityLabel={label} onPress={() => change(id)} disabled={disabled}
        style={({ pressed }) => [choices.tile, selected && choices.selected, pressed && styles.pressed]}>
        <MailProviderMark provider={id} /><Text style={choices.label}>{label}</Text>
        {selected && <View accessible={false} style={choices.check}>
          <Ionicons name="checkmark-circle" size={14} color={styles.accent.color} /></View>}
      </Pressable>;
    })}</View>
  </View>;
}

function SignInMethods({ methods, selected, choose, disabled }: {
  methods: MailAuthMethod[]; selected: MailAuthMethod; choose: (method: MailAuthMethod) => void; disabled: boolean;
}) {
  const styles = useMailStyles();
  const choices = useProviderStyles();
  return <View style={styles.group}><Text style={styles.label}>{t('client.mail.signInMethod')}</Text>
    <View accessibilityRole="radiogroup" style={choices.grid}>{methods.map(method => {
      const active = method === selected;
      const label = t(method === 'oauth' ? 'client.mail.googleSignIn' : 'client.mail.useAppPassword');
      return <Pressable key={method} accessibilityRole="radio" accessibilityLabel={label}
        accessibilityState={{ selected: active, disabled }} disabled={disabled} onPress={() => choose(method)}
        style={({ pressed }) => [choices.tile, choices.method, active && choices.selected, pressed && styles.pressed]}>
        <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={16}
          color={active ? styles.accent.color : styles.thumb.color} />
        <Text style={choices.label}>{label}</Text>
      </Pressable>;
    })}</View>
  </View>;
}

function PasswordField({ provider, value, change, disabled, openUrl }: {
  provider: MailProvider; value: string; change: (value: string) => void; disabled: boolean;
  openUrl: MailState['openConnectionUrl'];
}) {
  const styles = useMailStyles();
  const choices = useProviderStyles();
  const [linkFailed, setLinkFailed] = useState(false);
  const gmail = provider === 'gmail';
  const manual = provider === 'other';
  const standardLabel = gmail ? 'client.mail.appPassword' : 'client.mail.authorizationCode';
  const label = manual ? 'client.mail.customPassword' : standardLabel;
  const guide = mailCredentialGuides[provider];
  const guideLabel = t(gmail ? 'client.mail.manageGoogleAppPasswords' : 'client.mail.getAuthorizationCode');
  const manage = () => {
    if (!guide) return;
    setLinkFailed(false);
    void openUrl(guide).catch(() => setLinkFailed(true));
  };
  return <View style={styles.group}>
    <MailField label={t(label)} value={value}
      onChangeText={change} autoCorrect={false} autoComplete="off" secureTextEntry editable={!disabled} />
    {!manual && <Text style={styles.caption}>
      {t(gmail ? 'client.mail.gmailAppPasswordHelp' : 'client.mail.authorizationHelp')}</Text>}
    {guide && <Pressable accessibilityRole="link" accessibilityLabel={guideLabel}
      disabled={disabled} onPress={manage} style={({ pressed }) => [choices.link, pressed && styles.pressed]}>
      <Text style={[styles.label, styles.quietText, choices.linkText]}>{guideLabel}</Text>
      <Ionicons name="open-outline" size={15} color={styles.accent.color} />
    </Pressable>}
    {linkFailed && <Text accessibilityRole="alert" style={[styles.caption, styles.dangerText]}>
      {t('client.mail.failed')}</Text>}
  </View>;
}

function OAuthConfirmation({ state, code, setCode }: {
  state: MailState; code: string; setCode: (value: string) => void;
}) {
  const styles = useMailStyles();
  const [failed, setFailed] = useState(false);
  return <View style={styles.group}>
    <MailField label={t('client.mail.confirmationCode')} value={code} onChangeText={setCode}
      autoCorrect={false} autoComplete="one-time-code" editable={!state.changingAccount} />
    <Text style={styles.muted}>{t('client.mail.awaitingAuthorization')}</Text>
    <MailButton quiet label={t('client.mail.continueConnection')} icon="open-outline"
      disabled={state.changingAccount} action={() => {
        setFailed(false); void state.openConnectionUrl(state.authorizationUrl).catch(() => setFailed(true));
      }} />
    {failed && <Text accessibilityRole="alert" style={[styles.muted, styles.dangerText]}>
      {t('client.mail.failed')}</Text>}
  </View>;
}

function LoginFields({ state, provider, method, email, servers, changeServers, done }: {
  state: MailState; provider: MailProvider; method: MailAuthMethod; email: string;
  servers: MailServerSettings; changeServers: (next: MailServerSettings) => void; done: () => void;
}) {
  const styles = useMailStyles();
  const [code, setCode] = useState('');
  const oauth = method === 'oauth';
  const manual = provider === 'other';
  const passwordReady = provider === 'gmail' && !oauth ? isValidGmailAppPassword(code) : !!code.trim();
  const ready = !!email.trim() && ((oauth && !state.oauthPending) || passwordReady)
    && (!manual || isValidMailServers(servers));
  const submit = async () => {
    if (!ready || state.changingAccount) return;
    const options = manual ? { method, servers } : { method };
    const connected = state.oauthPending ? await state.finishOAuth(code.trim())
      : await state.connect(provider, email, code, options);
    if (connected) done();
  };
  const action = state.oauthPending ? 'client.mail.finishConnection'
    : oauth ? 'client.mail.continueConnection' : 'client.mail.connect';
  return <>
    {state.oauthPending && <OAuthConfirmation state={state} code={code} setCode={setCode} />}
    {manual && <MailServerFields settings={servers} change={changeServers} disabled={state.changingAccount} />}
    {!oauth && <PasswordField provider={provider} value={code} change={setCode} disabled={state.changingAccount}
      openUrl={state.openConnectionUrl} />}
    <View style={styles.softBox}><Ionicons name="lock-closed-outline" size={18} color={styles.thumb.color} />
      <Text style={styles.caption}>{t('client.mail.credentialPrivacy')}</Text></View>
    <MailButton style={styles.stretch} label={t(action)}
      icon={oauth && !state.oauthPending ? 'open-outline' : 'link-outline'} action={() => void submit()}
      disabled={state.changingAccount || !ready} />
  </>;
}

export function ConnectMail({ state, done }: { state: MailState; done: () => void }) {
  const styles = useMailStyles();
  const [choice, choose] = useState<MailProvider>();
  const [chosenMethod, chooseMethod] = useState<MailAuthMethod>();
  const [email, setEmail] = useState('');
  const [servers, setServers] = useState<MailServerSettings>(DEFAULT_MAIL_SERVERS);
  const provider = choice && state.providers.includes(choice) ? choice : state.providers[0];
  const methods = provider ? state.providerMethods[provider] ?? [] : [];
  const method = chosenMethod && methods.includes(chosenMethod) ? chosenMethod : methods[0];
  const locked = state.changingAccount || state.oauthPending;
  return <MailScroll label={t('client.mail.addAccount')}><View style={styles.section}>
    <ProviderChoices providers={state.providers} value={provider} disabled={locked}
      change={id => { if (id !== provider) { choose(id); chooseMethod(undefined); state.clearError(); } }} />
    {provider === 'gmail' && method && methods.length > 1 && <SignInMethods methods={methods} selected={method}
      disabled={locked} choose={next => { if (next !== method) { chooseMethod(next); state.clearError(); } }} />}
    <MailField label={t('client.mail.email')} value={email} onChangeText={setEmail} keyboardType="email-address"
      autoComplete="email" autoCorrect={false} editable={!locked} />
    {provider && method ? <LoginFields key={provider + '/' + method} state={state} provider={provider}
      method={method} email={email} servers={servers} changeServers={setServers} done={done} />
      : <Text style={styles.muted}>{t('client.mail.noProviders')}</Text>}
  </View></MailScroll>;
}

const useProviderStyles = createThemedStyles(color => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, justifyContent: 'space-between' },
  tile: { width: '48.75%', minHeight: 54, paddingHorizontal: 9, paddingVertical: 8,
    flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12,
    backgroundColor: color('#ffffff', 'surface'), borderColor: color('#dce6e0', 'border') },
  selected: { backgroundColor: color('#edf7f1', 'accentSoft'), borderColor: color('#258067', 'accent') },
  label: { ...textMetrics(14, 20), flex: 1, color: color('#192d29', 'ink'), fontWeight: '600' },
  check: { position: 'absolute', top: 2, right: 2 },
  method: { minHeight: 44, borderRadius: 10 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 44 },
  linkText: { flexShrink: 1 },
}));
