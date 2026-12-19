import { Ionicons } from '@expo/vector-icons';
import { memo, useMemo } from 'react';
import { ActivityIndicator, Image, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useCommittedCallback } from '../../vendor/shared/chat/useCommittedCallback';
import { formatMailDate } from '../../vendor/shared/mailbox/presentation';
import { mailRowParticipants } from '../../vendor/shared/mailbox/participants';
import type { LocatedMailSummary } from '../../vendor/shared/mailbox/client';
import { getLocale, t } from '../i18n';
import { MailButton, MailIcon, MailScroll } from './Controls';
import { MailAvatar } from './MailAvatar';
import { MailRows } from './MailRows';
import type { MailPositions } from './useMailPosition';
import { MailSearch } from './MailSearch';
import type { MailState } from './MailForms';
import { useMailStyles } from './styles';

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

export function MailListPlaceholder() {
  const styles = useMailStyles();
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={styles.placeholder}>
    {Array.from({ length: 6 }, (_, index) => <View style={styles.row} key={index}>
      <View style={[styles.avatar, styles.placeholderFill]} />
      <View style={[styles.rowContent, styles.placeholderContent]}>
        <View style={[styles.placeholderFill, styles.placeholderLine, { width: '36%' }]} />
        <View style={[styles.placeholderFill, styles.placeholderLine, { width: index % 2 ? '56%' : '72%' }]} />
      </View>
    </View>)}
  </View>;
}

type RowPerson = ReturnType<typeof mailRowParticipants>['primary'];

function RowContact({ person, primary, unread }: { person: RowPerson; primary?: boolean; unread?: boolean }) {
  const styles = useMailStyles();
  const { fontScale } = useWindowDimensions();
  return <View style={[styles.contact, primary && { flexGrow: 1, flexBasis: 135 * fontScale }]}>
    <Text style={styles.contactLabel}>{person.label}</Text>
    <Text numberOfLines={1} style={[primary ? styles.name : styles.caption, unread && styles.bold]}>
      {person.name}</Text>
    {person.extra > 0 && <Text style={styles.contactCount}>+{person.extra}</Text>}
  </View>;
}

const MessageRow = memo(function MessageRow({ item, source, open, disabled, locale, sent }: {
  item: LocatedMailSummary; source?: string; open: (item: LocatedMailSummary) => void; disabled: boolean; locale: string;
  sent: boolean;
}) {
  const styles = useMailStyles();
  const { primary, secondary } = mailRowParticipants(item, sent);
  const subject = item.subject || t('client.mail.noSubject');
  const date = formatMailDate(item.date, locale, 'compact');
  const accountLabel = source && t('client.mail.sourceAccount', { email: source });
  const describe = (person: RowPerson) => [person.label, person.title || person.name,
    person.extra > 0 && '+' + person.extra].filter(Boolean).join(' ');
  const label = [item.unread && t('client.mail.unread'), describe(primary), describe(secondary), subject, date, accountLabel]
    .filter(Boolean).join(', ');
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={() => open(item)}
    style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    <MailAvatar initial={primary.initial} tone={primary.tone} />
    <View style={styles.rowContent}>
      <View style={styles.rowFirst}>
        <RowContact person={primary} primary unread={item.unread} />
        <Text numberOfLines={1} style={[styles.caption, styles.rowDate]}>{date}</Text>
      </View>
      <RowContact person={secondary} />
      <View style={styles.rowSecond}>
        {item.unread && <View style={styles.unreadDot} />}
        <Text numberOfLines={2} style={[styles.preview, item.unread && styles.bold]}>{subject}</Text>
      </View>
      {!!source && <Text style={styles.caption} numberOfLines={1}>{source}</Text>}
    </View>
  </Pressable>;
});

export function MailList({ state, active, refreshLoading, compose, navigated }: {
  state: MailState; active: boolean; refreshLoading: boolean; compose: () => void; navigated: () => void;
}) {
  const styles = useMailStyles();
  const addresses = useMemo(() => new Map(state.accounts.map(account => [account.id, account.email])), [state.accounts]);
  const positions = useMemo<MailPositions>(() => new Map(), [state.more]);
  const scope = JSON.stringify([state.accountId, state.folderId, state.query]);
  const locale = getLocale();
  const open = useCommittedCallback((item: LocatedMailSummary) => { navigated(); void state.openMessage(item); });
  const waiting = (!state.catalogLoaded || state.busy) && !state.loadingMore && !state.messages.length && !state.error;
  const partial = state.allInboxes && state.partialAccountIds.length > 0;
  const empty = !state.messages.length && !state.next && !state.busy && !state.error && !partial;
  const emptyLabel = state.query ? 'client.mail.noSearchResults'
    : state.allInboxes ? 'client.mail.allInboxesEmpty' : 'client.mail.empty';
  return <>
    <View style={styles.searchOuter}>
      {state.features.search && <MailSearch key={JSON.stringify([state.accountId, state.folderId])}
        query={state.query} search={state.search} />}
      {state.syncingInboxes && <Text style={styles.caption}>{t('client.app.syncing')}</Text>}
      {state.total !== null && <Text style={styles.caption}>{t('client.mail.messageCount', { count: state.total })}</Text>}
      <MailIcon label={t('client.mail.refresh')} icon="refresh-outline" loading={refreshLoading}
        disabled={state.busy} action={() => { navigated(); void state.refresh(); }} />
    </View>
    {partial && <View style={styles.notice}>
      <Ionicons name="alert-circle-outline" size={18} color={styles.thumb.color} />
      <Text accessibilityLiveRegion="polite" style={[styles.muted, styles.optionMain]}>
        {t(state.inboxNotice)}</Text>
      <MailButton label={t('client.mail.retryInboxes')} quiet action={state.retryInboxes} disabled={state.busy} />
    </View>}
    <View style={styles.listViewport}>
      {waiting ? <MailListPlaceholder /> : <MailRows key={scope} scope={scope} positions={positions}
        readerKey={state.openingKey || state.message?.key}
        active={active} state={state} renderRow={item => <MessageRow item={item} disabled={!state.canOpenMessage(item)}
            source={state.allInboxes ? addresses.get(item.accountId) : undefined}
            locale={locale} open={open} sent={state.sentFolder} />}
        empty={empty ? <View style={styles.emptyFolder}>
            <View style={styles.emptyIcon}>
              <Ionicons name="file-tray-outline" size={26} color={styles.thumb.color} /></View>
            <Text style={styles.muted}>{t(emptyLabel)}</Text>
          </View> : null}
        footer={<View style={styles.listEnd}>
          {state.paginationLabel && <View style={styles.pageStatus}>
            {state.busy && <ActivityIndicator accessible={false} size="small" color={styles.thumb.color} />}
            <Text accessibilityLiveRegion="polite" style={styles.muted}>{t(state.paginationLabel)}</Text>
          </View>}
          {!!state.next && !state.paginationLabel &&
            <MailButton label={t('client.mail.more')} quiet style={styles.moreButton}
              action={state.more} disabled={state.busy} />}
        </View>} />}
      <MailButton label={t('client.mail.compose')} icon="pencil-outline" style={styles.floating}
        action={compose} />
    </View>
  </>;
}
