import { useThemeColor } from '../theme/store';
import { t, useLanguage } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACCOUNT_TOTP, resolveTotpDraft, withAccountPreset } from '../../vendor/shared/totp/accountBinding';
import { BottomSheet } from '../components/BottomSheet';
import { SheetScrollView } from '../components/SheetScrollView';
import { normalizeTotpSecret, parseOtpAuthUri } from './totp';
import { TotpQrScanner } from './TotpQrScanner';
import { useTotpStyles as useStyles } from './styles';
import type { TotpAlgorithm, TotpDraft, TotpEntry } from './types';

interface TotpFormSheetProps {
  entry: TotpEntry | null;
  onCancel: () => void;
  onSave: (draft: TotpDraft) => void;
  startWithScanner?: boolean;
  visible: boolean;
}

const DEFAULT_DRAFT: TotpDraft = {
  issuer: '',
  accountName: '',
  secret: '',
  ...ACCOUNT_TOTP,
};

function OptionRow<T extends string | number>({ options, selected, onChange }: {
  onChange: (value: T) => void;
  options: readonly T[];
  selected: T;
}) {
  const styles = useStyles();
  useLanguage();
  return <View style={styles.optionRow}>{options.map((value) => {
    const active = selected === value;
    return <Pressable key={value} onPress={() => onChange(value)}
      style={[styles.option, active && styles.optionActive]}>
      <Text style={[styles.optionText, active && styles.optionTextActive]}>{value}</Text>
    </Pressable>;
  })}</View>;
}

export function TotpFormSheet({
  entry,
  onCancel,
  onSave,
  startWithScanner = false,
  visible,
}: TotpFormSheetProps) {
  const styles = useStyles();
  const color = useThemeColor();
  useLanguage();
  const [draft, setDraft] = useState<TotpDraft>(DEFAULT_DRAFT);
  const [periodInput, setPeriodInput] = useState('30');
  const [error, setError] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const accountInput = useRef<TextInput>(null);
  const secretInput = useRef<TextInput>(null);
  const official = Boolean(draft.chatGptBinding);
  const presetLabel = t(official ? 'client.totpBinding.custom' : 'client.totpBinding.official');
  const accountLabel = t(official ? 'client.totpBinding.email' : 'client.settings.accountName');

  useEffect(() => {
    if (!visible) return;
    const initial = entry ? {
      issuer: entry.issuer,
      chatGptBinding: entry.chatGptBinding,
      accountName: entry.accountName,
      secret: entry.secret,
      algorithm: entry.algorithm,
      digits: entry.digits,
      period: entry.period,
    } : DEFAULT_DRAFT;
    setDraft(initial);
    setPeriodInput(String(initial.period));
    setError('');
    setShowSecret(false);
    setScannerOpen(!entry && startWithScanner);
  }, [entry, startWithScanner, visible]);

  const patchDraft = <K extends keyof TotpDraft>(key: K, value: TotpDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const applyQrValue = (value: string) => {
    setScannerOpen(false);
    try {
      const parsed = resolveTotpDraft(draft, parseOtpAuthUri(value));
      if (typeof parsed === 'string') return setError(t(parsed));
      setDraft(parsed);
      setPeriodInput(String(parsed.period));
      setError('');
    } catch {
      setError(t("client.mobile.noValidAuthenticatorQrCodeFoundTryAgainOrEnter"));
    }
  };

  const save = () => {
    try {
      const imported = draft.secret.trim().toLowerCase().startsWith('otpauth://')
        ? parseOtpAuthUri(draft.secret) : undefined;
      const secret = resolveTotpDraft(imported ? draft
        : { ...draft, secret: normalizeTotpSecret(draft.secret), period: Number(periodInput) }, imported);
      if (typeof secret === 'string') return setError(t(secret));
      if (!secret.issuer.trim() || !secret.accountName.trim()) throw new Error('missing-fields');
      if (!Number.isInteger(secret.period) || secret.period < 15 || secret.period > 120) {
        throw new Error('invalid-period');
      }
      onSave(secret);
      onCancel();
    } catch {
      setError(t("client.mobile.checkTheServiceNameAccountKeyAndRefreshPeriod"));
    }
  };

  return <>
    <BottomSheet fullWidthContent visible={visible && !scannerOpen} tall title={entry ? t("client.settings.edit2faKey") : t("client.settings.add2faKey")}
      subtitle={t("client.mobile.supportsStandardAuthenticatorKeysAndQrCodes")} onClose={onCancel}
      actions={[{ label: t("client.accounts.cancel"), onPress: onCancel }, { label: t("client.projectBrowser.save"), tone: 'primary', onPress: save }]}>
      <SheetScrollView style={styles.formScroll} contentContainerStyle={styles.formContent}
        keyboardShouldPersistTaps="handled">
        {!entry ? <Pressable style={styles.qrButton} onPress={() => setScannerOpen(true)}>
          <Text style={styles.qrButtonText}>{t("client.mobile.scanQrCodeToFillIn")}</Text>
        </Pressable> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Text style={styles.fieldLabel}>{t("client.settings.serviceName")}</Text>
        <View style={styles.serviceRow}>
          <TextInput value={draft.issuer} accessibilityLabel={t('client.settings.serviceName')}
            returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => accountInput.current?.focus()}
            onChangeText={issuer => setDraft(current => withAccountPreset({ ...current, issuer }, false))}
            placeholder={t("client.mobile.forExampleGithub")} placeholderTextColor={color("#98a9a0", 'muted')}
            style={[styles.input, styles.serviceInput]} maxLength={160} />
          <Pressable accessibilityRole="button" accessibilityLabel={presetLabel} style={styles.preset}
            onPress={() => {
              setDraft(current => withAccountPreset({ ...current, issuer: '' }, !official));
              setError('');
            }}>
            <Ionicons name={official ? 'pencil-outline' : 'person-add-outline'} size={14}
              color={color('#008956', 'accent')} />
            <Text style={styles.presetText}>{presetLabel}</Text>
          </Pressable>
        </View>
        {official && <Text style={styles.bindingHint}>{t('client.totpBinding.hint')}</Text>}
        <Text style={styles.fieldLabel}>{accountLabel}</Text>
        <TextInput ref={accountInput} value={draft.accountName} onChangeText={value => patchDraft('accountName', value)}
          returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => secretInput.current?.focus()}
          accessibilityLabel={accountLabel}
          autoCapitalize="none" autoCorrect={false} keyboardType={official ? 'email-address' : 'default'}
          placeholder={official ? 'name@example.com' : t("client.mobile.emailOrUsername")}
          placeholderTextColor={color("#98a9a0", 'muted')} style={styles.input} maxLength={320} />
        <Text style={styles.fieldLabel}>{t("client.mobile.secretKey")}</Text>
        <View style={styles.secretRow}>
          <TextInput ref={secretInput} value={draft.secret} accessibilityLabel={t('client.mobile.secretKey')}
            onChangeText={(value) => patchDraft('secret', value)}
            placeholder={t("client.mobile.base32KeyOrOtpauthUrl")} placeholderTextColor={color("#98a9a0", 'muted')}
            autoCapitalize="characters" autoCorrect={false} secureTextEntry={!showSecret}
            style={[styles.input, styles.secretInput]} />
          <Pressable accessibilityRole="button" style={styles.revealButton}
            onPress={() => setShowSecret((current) => !current)}>
            <Text style={styles.revealText}>{t(showSecret ? 'client.mobile.hide' : 'client.mobile.view.db8db0')}</Text>
          </Pressable>
        </View>
        <Text style={styles.hint}>{t("client.mobile.keysAreKeptInYourPhoneSSecureStorageAnd")}</Text>
        <Text style={styles.fieldLabel}>{t("client.mobile.algorithm")}</Text>
        <OptionRow<TotpAlgorithm> options={['SHA1', 'SHA256', 'SHA512']} selected={draft.algorithm}
          onChange={(value) => patchDraft('algorithm', value)} />
        <Text style={styles.fieldLabel}>{t("client.mobile.codeDigits")}</Text>
        <OptionRow<6 | 8> options={[6, 8]} selected={draft.digits}
          onChange={(value) => patchDraft('digits', value)} />
        <Text style={styles.fieldLabel}>{t("client.mobile.refreshPeriodSeconds")}</Text>
        <TextInput value={periodInput} onChangeText={(value) => setPeriodInput(value.replace(/\D/g, '').slice(0, 3))}
          keyboardType="number-pad" placeholder="30" placeholderTextColor={color("#98a9a0", 'muted')} style={styles.input} />
        <Text style={styles.hint}>{t("client.mobile.choose15120SecondsUsually30")}</Text>
      </SheetScrollView>
    </BottomSheet>
    <TotpQrScanner visible={visible && scannerOpen} onClose={() => setScannerOpen(false)} onScan={applyQrValue} />
  </>;
}
