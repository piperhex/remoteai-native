import { useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { ApiError } from '../api/responseError';
import { DEFAULT_CLOUD_BASE_URL, saveLoginServer } from '../api/loginServer';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { t, useLanguage } from '../i18n';
import { useLoginStyles } from './loginStyles';

interface ServerSheetProps {
  server: string;
  onSave: (server: string) => void;
  onClose: () => void;
}

export function LoginServerSheet({ server, onSave, onClose }: ServerSheetProps) {
  useLanguage();
  const styles = useLoginStyles();
  const [draft, setDraft] = useState(server);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const label = t('client.mobile.cloudServerUrl');

  const edit = (value: string) => {
    setDraft(value);
    setError('');
  };
  const save = async () => {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      onSave(await saveLoginServer(draft));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : t('client.mobile.couldNotSaveTryAgain'));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return <BottomSheet visible title={t('client.app.settings')} onClose={onClose}
    fullWidthContent maxWidth={SHEET_READABLE_WIDTH} dismissible={!saving}
    actions={[
      { label: t('client.accounts.cancel'), onPress: onClose, disabled: saving },
      { label: t('client.projectBrowser.save'), onPress: save, tone: 'primary', loading: saving },
    ]}>
    <IndicatorScrollView label={label} thumbColor={styles.hint.color} contentContainerStyle={styles.sheetContent}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        {draft !== DEFAULT_CLOUD_BASE_URL && <Pressable accessibilityRole="button" disabled={saving}
          hitSlop={8} style={({ pressed }) => [styles.labelLink, pressed && styles.pressed]}
          onPress={() => edit(DEFAULT_CLOUD_BASE_URL)}>
          <Text style={styles.linkText}>{t('client.chat.restoreDefaults')}</Text>
        </Pressable>}
      </View>
      <View style={[styles.field, styles.plainField, focused && styles.focused]}>
        <TextInput accessibilityLabel={label} value={draft} editable={!saving} onChangeText={edit}
          autoCapitalize="none" autoCorrect={false} autoComplete="off" keyboardType="url" returnKeyType="done"
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onSubmitEditing={save}
          style={styles.input} placeholder={DEFAULT_CLOUD_BASE_URL} placeholderTextColor={styles.hint.color} />
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        : <Text style={styles.hint}>{t('client.app.onlyChangeThisIfYouUseYourOwnServer')}</Text>}
    </IndicatorScrollView>
  </BottomSheet>;
}
