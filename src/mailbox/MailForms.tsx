import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { isOAuthProvider, providerLabels, type MailProvider } from '../../vendor/shared/mailbox/client';
import type { useMailbox } from '../../vendor/shared/mailbox/useMailbox';
import { t } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { MailButton, MailField, MailScroll } from './Controls';
import { MailProviderMark } from './MailAvatar';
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

function OAuthConfirmation({ state, code, setCode }: {
  state: MailState; code: string; setCode: (value: string) => void;
}) {
  const styles = useMailStyles();
  const [failed, setFailed] = useState(false);
  return <View style={styles.group}>
    <MailField label={t('client.mail.confirmationCode')} value={code} onChangeText={setCode}
      autoCorrect={false} autoComplete="one-time-code" editable={!state.busy} />
    <Text style={styles.muted}>{t('client.mail.awaitingAuthorization')}</Text>
    <MailButton quiet label={t('client.mail.continueConnection')} icon="open-outline"
      disabled={state.busy} action={() => {
        setFailed(false); void Linking.openURL(state.authorizationUrl).catch(() => setFailed(true));
      }} />
    {failed && <Text accessibilityRole="alert" style={[styles.muted, styles.dangerText]}>
      {t('client.mail.failed')}</Text>}
  </View>;
}

export function ConnectMail({ state, done }: { state: MailState; done: () => void }) {
  const styles = useMailStyles();
  const [choice, choose] = useState<MailProvider>();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const provider = choice ?? state.providers[0];
  const oauth = !!provider && isOAuthProvider(provider);
  const ready = !!provider && !!email.trim() && ((oauth && !state.oauthPending) || !!code.trim());
  const submit = async () => {
    if (!provider || !ready || state.busy) return;
    const connected = state.oauthPending
      ? await state.finishOAuth(code.trim()) : await state.connect(provider, email, code);
    if (connected) done();
  };
  const action = state.oauthPending ? 'client.mail.finishConnection'
    : oauth ? 'client.mail.continueConnection' : 'client.mail.connect';
  return <MailScroll label={t('client.mail.addAccount')}><View style={styles.section}>
    <ProviderChoices providers={state.providers} value={provider} disabled={state.busy || state.oauthPending}
      change={id => { if (id !== provider) { choose(id); setCode(''); state.clearError(); } }} />
    <MailField label={t('client.mail.email')} value={email} onChangeText={setEmail} keyboardType="email-address"
      autoComplete="email" autoCorrect={false} editable={!state.busy && !state.oauthPending} />
    {state.oauthPending && <OAuthConfirmation state={state} code={code} setCode={setCode} />}
    {provider && !oauth && <View style={styles.group}>
      <MailField label={t('client.mail.authorizationCode')} value={code} onChangeText={setCode}
        autoCorrect={false} autoComplete="off" secureTextEntry editable={!state.busy} />
      <Text style={styles.caption}>{t('client.mail.authorizationHelp')}</Text>
    </View>}
    <View style={styles.softBox}><Ionicons name="lock-closed-outline" size={18} color={styles.thumb.color} />
      <Text style={styles.caption}>{t('client.mail.credentialPrivacy')}</Text></View>
    {provider ? <MailButton style={styles.stretch} label={t(action)} icon={oauth ? 'open-outline' : 'link-outline'}
      action={() => void submit()} disabled={state.busy || !ready} />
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
}));
