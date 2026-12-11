import { Text } from 'react-native';
import { type MailRefreshInterval, mailRefreshRange } from '../../vendor/shared/mailbox/refreshInterval';
import { useRefreshSettings } from '../../vendor/shared/mailbox/useRefreshSettings';
import { BottomSheet } from '../components/BottomSheet';
import { t } from '../i18n';
import { MailField } from './Controls';
import { useMailStyles } from './styles';

export function MailRefreshSettings({ interval, close }: { interval: MailRefreshInterval; close: () => void }) {
  const styles = useMailStyles();
  const form = useRefreshSettings(interval, close);
  return <BottomSheet visible title={t('client.app.settings')} onClose={form.close} dismissible={!form.saving}
    actions={[
      { label: t('client.mail.cancel'), onPress: form.close, disabled: form.saving },
      { label: t('client.projectBrowser.save'), tone: 'primary', onPress: form.save,
        disabled: !form.valid, loading: form.saving },
    ]}>
    <MailField label={t('client.mobile.refreshPeriodSeconds')} value={form.value} editable={!form.saving}
      keyboardType="number-pad" accessibilityHint={mailRefreshRange} onChangeText={form.setDraft} />
    <Text style={styles.caption}>{mailRefreshRange}</Text>
    {form.failed && <Text accessibilityRole="alert" style={[styles.muted, styles.dangerText]}>{t('client.mail.failed')}</Text>}
  </BottomSheet>;
}
