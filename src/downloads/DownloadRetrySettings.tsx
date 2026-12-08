import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { NativeModules, Pressable, Text, TextInput, View } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { t } from '../i18n';
import { useThemeColor } from '../theme/store';
import { parseRetryFields } from '../../vendor/shared/downloads/retrySettings';
import { deviceRetrySettings, saveDeviceRetrySettings } from './retrySettings';
import { colors, useStyles } from './styles';

export function DownloadRetrySettings() {
  const styles = useStyles(), color = useThemeColor();
  const [open, setOpen] = useState(false);
  const [attempts, setAttempts] = useState(''), [seconds, setSeconds] = useState('');
  const [saving, setSaving] = useState(false), [failed, setFailed] = useState(false);
  const value = parseRetryFields(attempts, seconds);
  const title = t('client.downloads.retrySettings.title');
  const edit = () => {
    const settings = deviceRetrySettings.read();
    setAttempts(String(settings.maxRetries)); setSeconds(String(settings.intervalSeconds));
    setFailed(false); setOpen(true);
  };
  const save = async () => {
    if (!value || saving) return;
    setSaving(true);
    try { await saveDeviceRetrySettings(value, NativeModules.FileDownloads); setOpen(false); }
    catch { setFailed(true); }
    finally { setSaving(false); }
  };
  const field = (label: string, input: string, change: (next: string) => void) => <View style={styles.retryField}>
    <Text style={styles.retryLabel}>{label}</Text>
    <TextInput accessibilityLabel={label} keyboardType="number-pad" value={input} onChangeText={change}
      editable={!saving} style={styles.retryInput} />
  </View>;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={edit} style={styles.back}>
      <Ionicons name="options-outline" size={22} color={color(colors.green, 'accent')} />
    </Pressable>
    <BottomSheet visible={open} title={title} onClose={() => setOpen(false)} dismissible={!saving} maxWidth={380}
      actions={[{ label: t('client.projectBrowser.save'), tone: 'primary', disabled: !value || saving,
        loading: saving, onPress: save }]}>
      <View style={styles.retryForm}>
        {field(t('client.downloads.retrySettings.attempts'), attempts, setAttempts)}
        <Text style={styles.retryHint}>{t('client.downloads.retrySettings.hint')}</Text>
        {field(t('client.downloads.retrySettings.interval'), seconds, setSeconds)}
        {failed && <Text accessibilityRole="alert" style={styles.retryLabel}>{t('client.downloads.retrySettings.saveFailed')}</Text>}
      </View>
    </BottomSheet>
  </>;
}
