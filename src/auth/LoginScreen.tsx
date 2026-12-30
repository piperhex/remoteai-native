import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAgreementConsent } from '../../vendor/shared/legal/useAgreementConsent';
import { DEFAULT_CLOUD_BASE_URL, login } from '../api/client';
import { Toast } from '../components/AppToast';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { displayError, t, useLanguage } from '../i18n';
import { LoginLanguagePicker } from '../settings/LanguagePicker';
import type { AuthSession } from '../types';
import { AgreementConsent } from './AgreementConsent';
import { LoginEmailLabel } from './LoginEmailLabel';
import { LoginServerSheet } from './LoginServerSheet';
import { useLoginStyles } from './loginStyles';

interface LoginProps {
  server: string;
  onServerChange: (server: string) => void;
  onLoggedIn: (session: AuthSession) => void;
}

function useLoginLayout(settingsOpen: boolean) {
  const { width, height } = useWindowDimensions();
  const [keyboardTop, setKeyboardTop] = useState<number>();
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', event => setKeyboardTop(event.endCoordinates.screenY));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardTop(undefined));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const available = settingsOpen || keyboardTop === undefined ? height : keyboardTop;
  return {
    narrow: width <= 360,
    short: available <= 700,
    showBrand: settingsOpen || keyboardTop === undefined || available >= 640,
  };
}

function LoginBrand({ short }: { short: boolean }) {
  const styles = useLoginStyles();
  return <View style={[styles.brand, short && styles.shortBrand]}>
    <Image source={require('../../assets/icon.png')} style={styles.logo} />
    <Text accessibilityRole="header" style={styles.title}>Remote AI</Text>
    <Text style={styles.subtitle}>{t('client.app.signInToManageYourUsageAndDevicesFromAnywhere')}</Text>
  </View>;
}

function Credentials({ consent, disabled, onSubmit }: {
  consent: ReturnType<typeof useAgreementConsent>;
  disabled: boolean;
  onSubmit: (email: string, password: string) => void;
}) {
  const styles = useLoginStyles();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [focus, setFocus] = useState<'email' | 'password'>();
  const passwordRef = useRef<TextInput>(null);
  const { width, fontScale } = useWindowDimensions();
  const compact = width <= 360 && fontScale >= 1.2;
  const submit = () => onSubmit(email, password);
  return <>
    <LoginEmailLabel disabled={disabled} />
    <View style={[styles.field, compact && styles.plainField, focus === 'email' && styles.focused]}>
      {!compact && <Ionicons name="mail-outline" size={19}
        style={focus === 'email' ? styles.accent : styles.fieldIcon} />}
      <TextInput accessibilityLabel={t('client.app.email')} value={email} onChangeText={setEmail}
        autoCapitalize="none" autoCorrect={false} autoComplete="email" keyboardType="email-address"
        returnKeyType="next" onSubmitEditing={() => passwordRef.current?.focus()} submitBehavior="submit"
        onFocus={() => setFocus('email')} onBlur={() => setFocus(undefined)}
        placeholder="name@example.com" placeholderTextColor={styles.hint.color} style={styles.input}
        editable={!disabled} />
    </View>
    <Text style={[styles.label, styles.secret]}>{t('client.accounts.password')}</Text>
    <View style={[styles.field, compact && styles.plainField, focus === 'password' && styles.focused]}>
      {!compact && <Ionicons name="lock-closed-outline" size={19}
        style={focus === 'password' ? styles.accent : styles.fieldIcon} />}
      <TextInput ref={passwordRef} accessibilityLabel={t('client.accounts.password')} value={password}
        onChangeText={setPassword} secureTextEntry={!visible} autoComplete="password" autoCapitalize="none"
        autoCorrect={false} onFocus={() => setFocus('password')} onBlur={() => setFocus(undefined)}
        placeholder={t('client.app.enterYourPassword')} placeholderTextColor={styles.hint.color}
        style={styles.input} editable={!disabled} returnKeyType="go" onSubmitEditing={submit} />
      <Pressable accessibilityRole="button" disabled={disabled} onPress={() => setVisible(!visible)}
        accessibilityLabel={t(visible ? 'client.accounts.hidePassword' : 'client.accounts.showPassword')}
        style={({ pressed }) => [styles.reveal, pressed && styles.pressed]}>
        <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={20} style={styles.fieldIcon} />
      </Pressable>
    </View>
    <AgreementConsent consent={consent} disabled={disabled} />
    <LoginActions disabled={disabled} onSubmit={submit} />
  </>;
}

function LoginActions({ disabled, onSubmit }: { disabled: boolean; onSubmit: () => void }) {
  const styles = useLoginStyles();
  return <Pressable accessibilityRole="button" accessibilityLabel={t('client.app.signIn')} disabled={disabled}
    onPress={onSubmit}
    style={({ pressed }) => [styles.primary, pressed && styles.pressed, disabled && styles.disabled]}>
    {disabled ? <ActivityIndicator color="#fff" />
      : <Text style={styles.primaryText}>{t('client.app.signIn')}</Text>}
  </Pressable>;
}

export function LoginScreen({ server, onServerChange, onLoggedIn }: LoginProps) {
  useLanguage();
  const styles = useLoginStyles();
  const consent = useAgreementConsent();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { narrow, short, showBrand } = useLoginLayout(settingsOpen);
  const [submitting, setSubmitting] = useState(false);
  const requestLogin = (email: string, password: string) => {
    if (submitting || settingsOpen) return;
    if (!email.trim() || !password) {
      Toast.fail(t('client.app.enterYourEmailAndPassword'));
      return;
    }
    Keyboard.dismiss();
    void consent.request('login', async () => {
      setSubmitting(true);
      try {
        onLoggedIn(await login(server, email, password));
      } catch (error) {
        Toast.fail(t('client.mobile.couldNotSignIn', { value1: displayError(error) }));
      } finally {
        setSubmitting(false);
      }
    });
  };

  return <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <SafeAreaView style={styles.page}>
      <IndicatorScrollView fill label={t('client.app.signIn')} thumbColor={styles.hint.color}
        contentContainerStyle={[styles.scroll, narrow && styles.narrowScroll, short && styles.shortScroll]}>
        <View style={styles.toolbar}>
          <LoginLanguagePicker />
          <Pressable accessibilityRole="button" accessibilityLabel={t('client.app.settings')} disabled={submitting}
            onPress={() => { Keyboard.dismiss(); setSettingsOpen(true); }}
            style={({ pressed }) => [styles.settings, pressed && styles.pressed, submitting && styles.disabled]}>
            <Ionicons name="settings-outline" size={22} style={styles.settingsIcon} />
            {server !== DEFAULT_CLOUD_BASE_URL && <View style={styles.customServer} />}
          </Pressable>
        </View>
        <View style={[styles.content, short && styles.shortContent]}>
          {showBrand && <LoginBrand short={short} />}
          <View style={[styles.card, narrow && styles.narrowCard]}>
            <Credentials consent={consent} disabled={submitting} onSubmit={requestLogin} />
          </View>
        </View>
      </IndicatorScrollView>
      {settingsOpen && <LoginServerSheet server={server} onClose={() => setSettingsOpen(false)}
        onSave={value => { onServerChange(value); setSettingsOpen(false); }} />}
    </SafeAreaView>
  </KeyboardAvoidingView>;
}
