import { useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useNativeBrowser } from '../browser/context';
import { mailtoDraft } from '../../vendor/shared/mailbox/mailtoDraft';
import { useMailbox } from '../../vendor/shared/mailbox/useMailbox';
import { t } from '../i18n';
import type { AuthSession } from '../types';
import { ComposeMail } from './MailLetter';
import { createNativeMailbox } from './transport';
import { useNativeMailCache } from './useNativeMailCache';
import { useMailStyles } from './styles';

export function MailtoTab({ session, url }: { session: AuthSession; url: string }) {
  const client = useMemo(() => createNativeMailbox(session), [session]);
  const browser = useNativeBrowser();
  const cache = useNativeMailCache(session);
  const state = useMailbox(client, async target => browser.openTab(target), cache, false);
  const [sent, setSent] = useState(false);
  const styles = useMailStyles();
  const accountId = state.accountId || state.accounts[0]?.id;
  const draft = useMemo(() => mailtoDraft(url), [url]);
  return <View style={styles.page}>
    {!!state.error && <Text accessibilityRole="alert" style={styles.muted}>{t(state.error)}</Text>}
    {sent ? <Text style={styles.muted}>{t('client.mail.sent')}</Text> : accountId
      ? <ComposeMail state={state} initial={{ ...draft, accountId, chooseSender: state.accounts.length > 1 }}
          sent={() => setSent(true)} />
      : state.busy ? <ActivityIndicator /> : <Text style={styles.muted}>{t('client.mail.signIn')}</Text>}
  </View>;
}
