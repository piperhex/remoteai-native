import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { formatMailDate, mailSender } from '../../vendor/shared/mailbox/presentation';
import type { LocatedMailSummary } from '../../vendor/shared/mailbox/client';
import { BottomSheet } from '../components/BottomSheet';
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

function MailFolderHeading({ state, refreshLoading, clearNotice }: {
  state: MailState; refreshLoading: boolean; clearNotice: () => void;
}) {
  const styles = useMailStyles();
  const [open, setOpen] = useState(false);
  const title = state.folders.find(folder => folder.id === state.folderId)?.label || t('client.mail.folders');
  const account = state.accounts.find(item => item.id === state.accountId);
  const refresh = <MailIcon label={t('client.mail.refresh')} icon="refresh-outline" loading={refreshLoading}
    disabled={state.busy} action={() => { clearNotice(); void state.refresh(); }} />;
  if (state.allInboxes) return <View style={styles.headingBar}>
    <View style={styles.headingMain}>
      <Text accessibilityRole="header" style={styles.heading}>{t('client.mail.allAccounts')}</Text>
      <Text style={styles.caption}>{t('client.mail.allInboxesHint')}</Text>
    </View>{refresh}
  </View>;
  return <View style={styles.headingBar}><View style={styles.headingMain}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('client.mail.folders') + ', ' + title}
      disabled={!state.folders.length} onPress={() => setOpen(true)}
      style={({ pressed }) => [styles.headingChoice, pressed && styles.pressed]}>
      <Text style={styles.heading}>{title}</Text>
      <Ionicons name="chevron-down" size={17} color={styles.thumb.color} />
    </Pressable>
    {!!account && <Text numberOfLines={1} style={styles.caption}>{account.email}</Text>}
  </View>{refresh}
    {open && <BottomSheet visible title={t('client.mail.folders')} onClose={() => setOpen(false)} fullWidthContent>
      <MailScroll label={t('client.mail.folders')}>{state.folders.map(folder => {
        const selected = folder.id === state.folderId;
        return <Pressable key={folder.id} accessibilityRole="radio" accessibilityLabel={folder.accessibleLabel}
          accessibilityState={{ selected }} onPress={() => {
            setOpen(false); clearNotice(); if (!selected) void state.selectFolder(folder.id);
          }} style={({ pressed }) => [styles.option, selected && styles.selected, pressed && styles.pressed]}>
          <Ionicons name="folder-outline" size={19} color={styles.thumb.color} />
          <Text style={[styles.text, styles.optionMain]}>{folder.label}</Text>
          {selected && <Ionicons name="checkmark" size={18} color={styles.accent.color} />}
          {folder.count !== undefined && <Text style={styles.caption}>{folder.count}</Text>}
        </Pressable>;
      })}</MailScroll>
    </BottomSheet>}
  </View>;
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
    <MailFolderHeading state={state} refreshLoading={refreshLoading} clearNotice={navigated} />
    {state.features.search && <MailSearch key={state.accountId + '/' + state.folderId}
      query={state.query} total={state.total} search={state.search} />}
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
          {!!state.next && !!state.error && !state.loadingMore &&
            <MailButton label={t('client.mail.more')} quiet action={state.more} disabled={state.busy} />}
        </View>} />
      <MailButton label={t('client.mail.compose')} icon="pencil-outline" style={styles.floating}
        action={compose} />
    </View>
  </>;
}
