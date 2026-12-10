import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { formatMailDate, mailSender } from '../../vendor/shared/mailbox/presentation';
import type { LocatedMailSummary } from '../../vendor/shared/mailbox/client';
import { getLocale, t } from '../i18n';
import { MailButton, MailIcon, MailScroll } from './Controls';
import { MailAvatar } from './MailAvatar';
import { MailRows } from './MailRows';
import { MailSearch } from './MailSearch';
import type { MailState } from './MailForms';
import { useMailStyles } from './styles';

export function mailDate(raw: string, full = false) {
  return formatMailDate(raw, getLocale(), full ? 'full' : 'compact');
}

export function EmptyMailbox({ add }: { add: () => void }) {
  const styles = useMailStyles();
  return <MailScroll label={t('client.mail.title')}><View style={styles.emptyWrap}><View style={styles.welcome}>
    <Image source={require('../../vendor/shared/mailbox/welcome-envelope.webp')} accessible={false}
      resizeMode="contain" style={styles.welcomeImage} />
    <Text accessibilityRole="header" style={styles.emptyTitle}>{t('client.mail.emptyTitle')}</Text>
    <Text style={[styles.muted, styles.centerText]}>{t('client.mail.emptyHint')}</Text>
    <View style={styles.emptyAction}><MailButton label={t('client.mail.addAccount')} icon="add" action={add} /></View>
  </View></View></MailScroll>;
}

function MessageRow({ item, source, open, disabled }: {
  item: LocatedMailSummary; source?: string; open: () => void; disabled: boolean;
}) {
  const styles = useMailStyles();
  const sender = mailSender(item.from);
  const subject = item.subject || t('client.mail.noSubject');
  const date = mailDate(item.date);
  const accountLabel = source && t('client.mail.sourceAccount', { email: source });
  const label = [item.unread && t('client.mail.unread'), sender.name, subject, date, accountLabel]
    .filter(Boolean).join(', ');
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={open}
    style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    <MailAvatar initial={sender.initial} tone={sender.tone} />
    <View style={styles.rowContent}>
      <View style={styles.rowFirst}>
        <Text numberOfLines={1} style={[styles.name, item.unread && styles.bold]}>{sender.name}</Text>
        <Text numberOfLines={1} style={styles.caption}>{date}</Text>
      </View>
      <View style={styles.rowSecond}>
        {item.unread && <View style={styles.unreadDot} />}
        <Text numberOfLines={2} style={[styles.preview, item.unread && styles.bold]}>{subject}</Text>
      </View>
      {!!source && <Text style={styles.caption} numberOfLines={1}>{source}</Text>}
    </View>
  </Pressable>;
}

export function MailList({ state, active, refreshLoading, compose, navigated }: {
  state: MailState; active: boolean; refreshLoading: boolean; compose: () => void; navigated: () => void;
}) {
  const styles = useMailStyles();
  const addresses = new Map(state.accounts.map(account => [account.id, account.email]));
  const partial = state.allInboxes && state.partialAccountIds.length > 0;
  const unavailable = partial && !state.messages.length && state.partialAccountIds.length === state.accounts.length;
  const empty = !state.messages.length && !state.next && !state.busy && !state.error && !partial;
  const emptyLabel = state.query ? 'client.mail.noSearchResults'
    : state.allInboxes ? 'client.mail.allInboxesEmpty' : 'client.mail.empty';
  return <>
    <View style={styles.searchOuter}>
      {state.features.search && <MailSearch key={JSON.stringify([state.accountId, state.folderId])}
        query={state.query} search={state.search} />}
      {state.total !== null && <Text style={styles.caption}>{t('client.mail.messageCount', { count: state.total })}</Text>}
      <MailIcon label={t('client.mail.refresh')} icon="refresh-outline" loading={refreshLoading}
        disabled={state.busy} action={() => { navigated(); void state.refresh(); }} />
    </View>
    {partial && <View style={styles.notice}>
      <Ionicons name="alert-circle-outline" size={18} color={styles.thumb.color} />
      <Text accessibilityLiveRegion="polite" style={[styles.muted, styles.optionMain]}>
        {t(state.showingCached ? 'client.mail.showingCached'
          : unavailable ? 'client.mail.unavailable' : 'client.mail.partialInbox')}</Text>
      <MailButton label={t('client.mail.retryInboxes')} quiet action={state.retryInboxes} disabled={state.busy} />
    </View>}
    <View style={styles.listViewport}>
      <MailRows key={JSON.stringify([state.accountId, state.folderId, state.query])}
        active={active} state={state} renderRow={item => <MessageRow item={item} disabled={!state.canOpenMessage(item)}
            source={state.allInboxes ? addresses.get(item.accountId) : undefined}
            open={() => { navigated(); void state.openMessage(item); }} />}
        empty={empty ? <View style={styles.emptyFolder}>
            <View style={styles.emptyIcon}>
              <Ionicons name="file-tray-outline" size={26} color={styles.thumb.color} /></View>
            <Text style={styles.muted}>{t(emptyLabel)}</Text>
          </View> : null}
        footer={<View style={styles.listEnd}>
          {state.paginationLabel && <View style={styles.pageStatus}>
            {state.loadingMore && <ActivityIndicator accessible={false} size="small" color={styles.thumb.color} />}
            <Text accessibilityLiveRegion="polite" style={styles.muted}>{t(state.paginationLabel)}</Text>
          </View>}
          {!!state.next && !state.loadingMore &&
            <MailButton label={t('client.mail.more')} quiet style={styles.moreButton}
              action={state.more} disabled={state.busy} />}
        </View>} />
      <MailButton label={t('client.mail.compose')} icon="pencil-outline" style={styles.floating}
        action={compose} />
    </View>
  </>;
}
