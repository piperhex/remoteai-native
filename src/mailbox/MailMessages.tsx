import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { formatMailDate, mailSender } from '../../vendor/shared/mailbox/presentation';
import type { MailSummary } from '../../vendor/shared/mailbox/client';
import { BottomSheet } from '../components/BottomSheet';
import { getLocale, t } from '../i18n';
import { MailButton, MailIcon, MailScroll } from './Controls';
import { MailAvatar } from './MailAvatar';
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

function MailFolderHeading({ state, clearNotice }: { state: MailState; clearNotice: () => void }) {
  const styles = useMailStyles();
  const [open, setOpen] = useState(false);
  const title = state.folders.find(folder => folder.id === state.folderId)?.name || t('client.mail.folders');
  const account = state.accounts.find(item => item.id === state.accountId);
  return <View style={styles.headingBar}><View style={styles.headingMain}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('client.mail.folders') + ', ' + title}
      disabled={state.busy || !state.folders.length} onPress={() => setOpen(true)}
      style={({ pressed }) => [styles.headingChoice, pressed && styles.pressed]}>
      <Text style={styles.heading}>{title}</Text>
      <Ionicons name="chevron-down" size={17} color={styles.thumb.color} />
    </Pressable>
    {!!account && <Text numberOfLines={1} style={styles.caption}>{account.email}</Text>}
  </View><MailIcon label={t('client.mail.refresh')} icon="refresh-outline" disabled={state.busy}
    action={() => { clearNotice(); void state.refresh(); }} />
    {open && <BottomSheet visible title={t('client.mail.folders')} onClose={() => setOpen(false)} fullWidthContent>
      <MailScroll label={t('client.mail.folders')}>{state.folders.map(folder => {
        const selected = folder.id === state.folderId;
        return <Pressable key={folder.id} accessibilityRole="radio" accessibilityLabel={folder.name}
          accessibilityState={{ selected }} onPress={() => {
            setOpen(false); clearNotice(); if (!selected) void state.selectFolder(folder.id);
          }} style={({ pressed }) => [styles.option, selected && styles.selected, pressed && styles.pressed]}>
          <Ionicons name="folder-outline" size={19} color={styles.thumb.color} />
          <Text style={[styles.text, styles.optionMain]}>{folder.name}</Text>
          {selected && <Ionicons name="checkmark" size={18} color={styles.accent.color} />}
        </Pressable>;
      })}</MailScroll>
    </BottomSheet>}
  </View>;
}

function MessageRow({ item, open, disabled }: { item: MailSummary; open: () => void; disabled: boolean }) {
  const styles = useMailStyles();
  const sender = mailSender(item.from);
  const subject = item.subject || t('client.mail.noSubject');
  const date = mailDate(item.date);
  const label = [item.unread && t('client.mail.unread'), sender.name, subject, date].filter(Boolean).join(', ');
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
    </View>
  </Pressable>;
}

export function MailList({ state, compose, navigated }: {
  state: MailState; compose: () => void; navigated: () => void;
}) {
  const styles = useMailStyles();
  return <>
    <MailFolderHeading state={state} clearNotice={navigated} />
    <View style={styles.listViewport}>
      <MailScroll key={state.accountId + '/' + state.folderId} label={t('client.mail.title')}>
        {state.messages.map(item => <MessageRow key={item.id} item={item} disabled={state.busy}
          open={() => { navigated(); void state.openMessage(item.id); }} />)}
        {!state.messages.length && !state.busy && !state.error && <View style={styles.emptyFolder}>
          <View style={styles.emptyIcon}>
            <Ionicons name="file-tray-outline" size={26} color={styles.thumb.color} /></View>
          <Text style={styles.muted}>{t('client.mail.empty')}</Text>
        </View>}
        <View style={styles.listEnd}>{!!state.next &&
          <MailButton label={t('client.mail.more')} quiet action={state.more} disabled={state.busy} />}</View>
      </MailScroll>
      <MailButton label={t('client.mail.compose')} icon="pencil-outline" style={styles.floating}
        action={compose} disabled={state.busy} />
    </View>
  </>;
}
