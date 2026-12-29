import { useState } from 'react';
import { Linking, Pressable, Text, TextInput, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import type { AntigravityAccount } from '../../vendor/shared/accounts/antigravityAccounts';
import { antigravityMenu, type AntigravityManagement } from '../../vendor/shared/accounts/useAntigravityAccounts';
import { useAntigravityReauthorization } from '../../vendor/shared/accounts/useAntigravityLogin';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { accountColors as colors } from './styles';

interface MenuProps { manager: AntigravityManagement; account: AntigravityAccount; email: string }

export function AccountMenu({ manager, account, email }: MenuProps) {
  const [open, setOpen] = useState(false);
  const s = useStyles();
  const { id } = account;
  const close = () => setOpen(false);
  const dismiss = () => manager.setDialog(undefined);
  const dialog = manager.dialog?.id === id ? manager.dialog : null;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={t('client.app.moreActionsFor', { value1: email })}
      style={s.more} hitSlop={4} disabled={!manager.ready || manager.busy} onPress={() => setOpen(true)}>
      <Feather color={s.body.color} name="more-horizontal" size={16} />
    </Pressable>
    {open && <BottomSheet visible title={email} onClose={close} onBack={close} stackActions
      actions={antigravityMenu(manager, account, close).map(item => ({
        label: item.label, disabled: item.disabled, tone: item.danger ? 'danger' : 'neutral', onPress: item.onClick,
      }))} />}
    {dialog?.kind === 'login' && <Reauthorize manager={manager} id={id} />}
    {dialog?.kind === 'remove' && <BottomSheet visible title={t('client.officialAccounts.remove')}
      subtitle={email} onClose={dismiss} onBack={dismiss} actions={[
        { label: t('client.officialAccounts.cancel'), onPress: dismiss },
        { label: t('client.officialAccounts.remove'), tone: 'danger', disabled: account.active,
          onPress: () => { dismiss(); void manager.perform('delete', id); } },
      ]}><Text style={s.body}>{t('client.antigravity.removeHint')}</Text></BottomSheet>}
  </>;
}

function Reauthorize({ manager, id }: { manager: AntigravityManagement; id: string }) {
  useLanguage();
  const s = useStyles();
  const auth = useAntigravityReauthorization(manager, id, url => Linking.openURL(url));
  const { close, url, start, callback, showLink } = auth;
  const title = t('client.antigravity.title');
  return <BottomSheet visible fullWidthContent title={title} onClose={close} onBack={close}
    dismissible={!auth.busy} actions={url ? [
      { label: t('client.officialAccounts.reauthorize'), onPress: start, disabled: auth.busy },
      { label: t('client.officialAccounts.save'), onPress: auth.submit,
        tone: 'primary', loading: auth.busy, disabled: !callback.trim() },
    ] : [{ label: t('client.antigravity.signIn'), tone: 'primary', loading: auth.busy, onPress: start }]}>
    <IndicatorScrollView label={title} thumbColor={s.muted.color}>
      <View style={s.form}>
        <Text style={s.body}>{t('client.antigravity.signInHint')}</Text>
        {url && <>
          <Pressable accessibilityRole="button" onPress={() => void auth.open()}>
            <Text style={s.link}>{t('client.officialAccounts.openBrowser')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showLink }}
            onPress={auth.toggleLink}>
            <Text style={s.muted}>{t('client.officialAccounts.authorizationLink')}</Text>
          </Pressable>
          {showLink && <Text selectable style={s.body}>{url}</Text>}
          <Text style={s.body}>{t('client.antigravity.callback')}</Text>
          <TextInput multiline autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
            accessibilityLabel={t('client.antigravity.callback')} editable={!auth.busy} value={callback}
            onChangeText={auth.setCallback} style={[s.body, s.input]} />
          <Text style={s.muted}>{t('client.antigravity.callbackHint')}</Text>
        </>}
        {!!auth.error && <Text accessibilityRole="alert" style={s.error}>{auth.error}</Text>}
      </View>
    </IndicatorScrollView>
  </BottomSheet>;
}

const useStyles = createThemedStyles(color => ({
  more: { minHeight: 30, minWidth: 30, justifyContent: 'center', alignItems: 'center',
    borderWidth: 1, borderRadius: 6, borderColor: color(colors.track, 'border') },
  form: { paddingHorizontal: 20, gap: 10 },
  input: { padding: 8, minHeight: 84, borderWidth: 1, borderRadius: 8, borderColor: color(colors.muted, 'border') },
  body: { ...textMetrics(15, 21), color: color(colors.ink, 'ink') },
  error: { ...textMetrics(14, 20), color: color(colors.danger, 'danger') },
  muted: { ...textMetrics(14, 20), color: color(colors.muted, 'muted') },
  link: { ...textMetrics(15, 22), color: color(colors.green, 'accent'), fontWeight: '600' },
}));
