import { useState } from 'react';
import { Keyboard, Linking, Pressable, Text, View } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { t, useLanguage } from '../i18n';
import { useLoginStyles } from './loginStyles';

const DESKTOP_DOWNLOAD_URL = 'https://github.com/piperhex/remoteai/releases/latest';

export function LoginEmailLabel({ disabled }: { disabled: boolean }) {
  useLanguage();
  const styles = useLoginStyles();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const close = () => setOpen(false);
  const download = async () => {
    try { await Linking.openURL(DESKTOP_DOWNLOAD_URL); }
    catch { setError(true); }
  };
  const title = t('client.app.signUpInTheDesktopApp');
  return <View style={styles.labelRow}>
    <Text style={styles.label}>{t('client.app.email')}</Text>
    <Pressable disabled={disabled} accessibilityRole="button" hitSlop={8}
      style={({ pressed }) => [styles.labelLink, pressed && styles.pressed]}
      onPress={() => { Keyboard.dismiss(); setError(false); setOpen(true); }}>
      <Text style={styles.linkText}>{t('client.app.signUp')}</Text>
    </Pressable>
    {open && <BottomSheet visible title={title} onClose={close} fullWidthContent
      maxWidth={SHEET_READABLE_WIDTH} stackActions actions={[
        { label: t('client.app.downloadDesktopApp'), onPress: download, tone: 'primary' },
        { label: t('client.app.backToSignIn'), onPress: close },
      ]}>
      <IndicatorScrollView label={title} thumbColor={styles.hint.color} contentContainerStyle={styles.sheetContent}>
        <Text style={styles.hint}>{t('client.app.downloadTheLatestRemoteAiDesktopAppToCreateYour')}</Text>
        {error && <Text accessibilityRole="alert" style={styles.error}>
          {t('client.conversation.couldNotOpenTheLinkPleaseTryAgainShortly')}
        </Text>}
      </IndicatorScrollView>
    </BottomSheet>}
  </View>;
}
