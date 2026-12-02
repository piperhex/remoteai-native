import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { accountMatches, accountName } from '../../vendor/shared/lounge/names';
import { sendError } from '../../vendor/shared/lounge/contacts';
import type { LoungeAccount, LoungeSnapshot } from '../../vendor/shared/lounge/types';
import type { LoungeController } from '../../vendor/shared/lounge/controller';
import { BottomSheet } from '../components/BottomSheet';
import { SheetScrollView } from '../components/SheetScrollView';
import { displayText, t } from '../i18n';
import { LoungeNewChat } from '../lounge/LoungeNewChat';
import { useLoungeStyles } from '../lounge/styles';
import { useLoungeColor } from '../lounge/theme';
import { canShareToGroup, isPhoto, prepareLoungeFiles, type IncomingBatch } from './files';

export interface ShareLounge { controller: LoungeController; state: LoungeSnapshot }
type Step = 'destination' | 'recipients' | 'lookup' | 'confirm';
type ShareIcon = keyof typeof Ionicons.glyphMap;

function Choice({ label, icon, choose }: { label: string; icon: ShareIcon; choose: () => void }) {
  const styles = useLoungeStyles();
  const color = useLoungeColor();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} style={styles.chatRow} onPress={choose}>
    <Ionicons name={icon} size={22} color={color('#456c96', 'info')} />
    <Text style={[styles.rowTitle, styles.heading]}>{label}</Text>
    <Ionicons name="chevron-forward" size={17} color={color('#687c89', 'muted')} />
  </Pressable>;
}

export function ShareSheet({ batch, lounge, onAgent, onClose, onSent, initialError }: {
  batch: IncomingBatch; lounge: ShareLounge; onAgent: () => void; onClose: () => void;
  onSent: (retainFiles: boolean) => void; initialError?: string;
}) {
  const [step, setStep] = useState<Step>('destination');
  const [query, setQuery] = useState('');
  const [recipient, setRecipient] = useState<LoungeAccount>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const locked = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const styles = useLoungeStyles();
  const { state, controller } = lounge;
  const select = (user?: LoungeAccount) => { setRecipient(user); setStep('confirm'); setError(''); };
  const back = () => {
    if (locked.current) return;
    if (step === 'destination') onClose();
    else { setError(''); setStep(step === 'confirm' ? 'recipients' : 'destination'); }
  };
  const send = async () => {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError('');
    try {
      const draft = await prepareLoungeFiles(batch.files, recipient?.id);
      if (!mounted.current) return;
      if (recipient && !controller.snapshot().contacts.some(contact => contact.user.id === recipient.id)) {
        controller.selectConversation(recipient, { deferRead: true });
      }
      await controller.send(draft);
      onSent(!!draft.files?.length);
    } catch (cause) {
      setError(displayText(cause instanceof Error && cause.message === 'client.lounge.imageFailed'
        ? cause.message : sendError(cause)));
    } finally { locked.current = false; setBusy(false); }
  };
  if (step === 'lookup') return <LoungeNewChat controller={controller} state={state} select={select}
    close={() => setStep(current => current === 'lookup' ? 'recipients' : current)} />;
  const title = step === 'destination' ? t('client.downloads.share')
    : step === 'confirm' ? recipient ? accountName(recipient) : t('client.lounge.groupChat') : t('client.lounge.title');
  const people = state.contacts.filter(({ user }) => user.id !== state.user?.id && !state.blocked.includes(user.id)
    && accountMatches(user, query));
  return <BottomSheet visible title={title} onClose={onClose} onBack={step === 'destination' ? undefined : back}
    fullWidthContent dismissible={!busy} actions={step === 'confirm' ? [{
      label: t('client.lounge.send'), onPress: send, loading: busy, tone: 'primary',
      disabled: busy || state.status !== 'connected' || (!!recipient && !state.directAvailable),
    }] : undefined}>
    <SheetScrollView keyboardShouldPersistTaps="handled">
      {batch.files.map(file => <View key={file.uri} style={styles.chatRow}>
        <Ionicons name={isPhoto(file) ? 'image-outline' : 'document-outline'} size={18} color={styles.muted.color} />
        <Text style={styles.muted}>{file.name}</Text></View>)}
      {!batch.files.length && <Text style={styles.error}>{t('client.chat.couldNotAddTheFilePleaseChooseItAgain')}</Text>}
      {step === 'destination' && batch.files.length > 0 && <>
        <Choice icon="hardware-chip-outline" label={t('client.agentHub.title')} choose={onAgent} />
        <Choice icon="chatbubbles-outline" label={t('client.lounge.title')} choose={() => setStep('recipients')} />
      </>}
      {step === 'recipients' && <>
        <TextInput value={query} onChangeText={setQuery} style={styles.field}
          accessibilityLabel={t('client.lounge.searchChats')} placeholder={t('client.lounge.searchChats')} />
        {canShareToGroup(batch.files) && (!query.trim() || t('client.lounge.groupChat').includes(query.trim())) &&
          <Choice icon="people-outline" label={t('client.lounge.groupChat')} choose={() => select()} />}
        <Text style={styles.sectionLabel}>{t('client.lounge.privateChats')}</Text>
        {people.map(({ user }) => <Choice key={user.id} icon="person-outline" label={accountName(user)}
          choose={() => select(user)} />)}
        {!people.length && <Text style={styles.muted}>{t('client.lounge.noChats')}</Text>}
        {state.directAvailable && <Choice icon="person-add-outline" label={t('client.lounge.newChat')}
          choose={() => setStep('lookup')} />}
      </>}
      {state.status !== 'connected' && step !== 'destination' && <View style={styles.chatRow}>
        <ActivityIndicator /><Text style={styles.muted}>{t('client.lounge.connecting')}</Text></View>}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    </SheetScrollView>
  </BottomSheet>;
}
