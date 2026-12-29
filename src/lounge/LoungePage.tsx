import { useContext, useEffect, useRef, useState } from 'react';
import { BackHandler, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import type { LoungeController } from '../../vendor/shared/lounge/controller';
import type { LoungeMessage as Message } from '../../vendor/shared/lounge/types';
import { useMobileLounge } from '../../vendor/shared/lounge/useMobileLounge';
import { getLocale, t, useLanguage } from '../i18n';
import { LoungeMessage } from './LoungeMessage';
import { LoungeComposer } from './LoungeComposer';
import { LoungeComposerAction } from './LoungeComposerAction';
import { LoungeAvatarSettings, LoungeModeration } from './LoungeDialogs';
import { LoungePreview } from './LoungePreview';
import { LoungeHistory } from './LoungeHistory';
import { LoungeBlockDialog } from './LoungeBlockDialog';
import { LoungeChats, LoungeMembers } from './LoungeChats';
import { LoungeAbout } from './LoungeSheet';
import { LoungeHeading } from './LoungeHeading';
import { useLoungeStyles } from './styles';
import { useLoungeColor } from './theme';
import { LoungeProfile } from './LoungeProfile';
import { LoungeDeleteDialog } from './LoungeDeleteDialog';
import { LoungeNewChat } from './LoungeNewChat';
import { historyKey } from '../../vendor/shared/lounge/archive';
import { useLoungeListFocus } from './useLoungeListFocus';
import { useLoungeListScroll } from './useLoungeListScroll';
import type { LoungeComposerHandle } from '../../vendor/shared/lounge/mention';
import { useLoungeReadViewability } from './useLoungeReadViewability';
import { NativeBrowserContext } from '../browser/context';

export function LoungePage({ controller, onBack }: { controller: LoungeController; onBack: () => void }) {
  useLanguage();
  const styles = useLoungeStyles();
  const color = useLoungeColor();
  const active = !useContext(NativeBrowserContext)?.visible;
  const model = useMobileLounge(controller, active);
  const { state, contact } = model;
  const list = useRef<FlatList<Message>>(null);
  const composer = useRef<LoungeComposerHandle>(null);
  const messages = [...model.navigation.messages].reverse();
  const readViewability = useLoungeReadViewability<Message>({ controller, message: item => item,
    scope: `${state.conversation}:${model.chats}`, suspended: !active });
  const focus = useLoungeListFocus({ list, messages, focus: model.navigation.focus });
  const scroll = useLoungeListScroll({ list, model, reveal: focus.reveal });
  const [viewportHeight, setViewportHeight] = useState(0);
  const back = () => {
    if (model.chats) onBack();
    else model.setChats(true);
  };
  useEffect(() => {
    if (!active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  }, [model.chats, onBack, active]);
  return <GestureHandlerRootView style={styles.page}>
  <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    onLayout={event => setViewportHeight(event.nativeEvent.layout.height)}>
    {model.chats ? <LoungeChats model={model} controller={controller} onBack={onBack} /> : <>
      <LoungeHeading model={model} back={back} />
      <View style={styles.spacer}>
        <FlatList key={`thread:${state.conversation}`} ref={list} inverted data={messages}
          {...readViewability}
          contentContainerStyle={styles.list} style={styles.spacer} keyExtractor={item => `${item.sender.id}:${item.id}`}
          keyboardShouldPersistTaps="handled" scrollEventThrottle={32} onScrollToIndexFailed={focus.failed}
          onContentSizeChange={scroll.onContentSizeChange} onLayout={scroll.onLayout}
          onScroll={scroll.onScroll} onScrollBeginDrag={scroll.onScrollBeginDrag}
          onScrollEndDrag={scroll.onScrollEndDrag} onMomentumScrollBegin={scroll.onScrollBeginDrag}
          onMomentumScrollEnd={scroll.onScrollEndDrag}
          renderItem={({ item }) => <LoungeMessage message={item} own={item.sender.id === state.user?.id}
            reply={model.quote} blocked={state.blocked.includes(item.sender.id)}
            direct={item.sender.id !== state.user?.id && state.directAvailable ? () => model.select(item.sender) : undefined}
            profile={() => model.setProfile(item.sender)} controller={controller} locate={model.locate}
            mention={item.sender.id !== state.user?.id ? () => composer.current?.mention(item.sender) : undefined}
            highlighted={model.navigation.highlight === historyKey(item)}
            block={item.sender.id !== state.user?.id && state.directAvailable ? () => model.setBlocking(item.sender) : undefined}
            manage={state.policy.moderator ? model.setModerating : undefined}
            preview={model.setPreview} onImageLoad={scroll.follow} />}
          ListEmptyComponent={<View style={styles.empty}>
            <View style={styles.emptySymbol}>
              <Ionicons name="chatbubbles-outline" size={27} color={color('#456c96', 'info')} /></View>
            <Text style={styles.emptyTitle}>{t(contact ? 'client.lounge.directEmpty' : 'client.lounge.empty')}</Text>
            <Text style={styles.muted}>{t('client.lounge.emptyHint')}</Text>
            <Pressable accessibilityRole="button" style={styles.greeting} onPress={() => model.draftState.change({
              ...model.draftState.draft, text: t(contact ? 'client.lounge.directGreeting' : 'client.lounge.greeting'),
            })}><Text style={styles.chatsLabel}>{t(contact ? 'client.lounge.directGreeting' : 'client.lounge.greeting')}</Text>
            </Pressable>
          </View>} />
        {(model.showLatest || model.navigation.focus) && <Pressable accessibilityRole="button"
          accessibilityLabel={t('client.lounge.latest')}
          style={[styles.iconButton, styles.jumpLatest]} onPress={scroll.latest}>
          <Ionicons name="arrow-down" size={20} color={color('#456c96', 'info')} /></Pressable>}
      </View>
      {model.muted && <View style={styles.notice}><Text style={styles.muted}>{t('client.lounge.mutedUntil', {
        time: new Date(state.policy.mutedUntil!).toLocaleString(getLocale()),
      })}</Text></View>}
      {!!state.conversation && state.status === 'connected' && !state.directAvailable && <View style={styles.notice}>
        <Text style={styles.muted}>{t('client.lounge.directUpgrade')}</Text></View>}
      {state.historyError && <View style={styles.notice}>
        <Text accessibilityRole="alert" style={styles.muted}>{t('client.lounge.historySaveFailed')}</Text>
        <Pressable accessibilityRole="button" style={[styles.iconButton, state.historyRetrying && styles.disabled]}
          disabled={state.historyRetrying}
          accessibilityState={{ busy: state.historyRetrying }} onPress={() => void controller.retryHistory()}>
          <Text style={styles.link}>{t(state.historyRetrying ? 'client.shared.retrying' : 'client.lounge.historyRetry')}</Text>
        </Pressable></View>}
      {model.navigation.error && <View style={styles.notice}><Text accessibilityRole="alert" style={styles.muted}>
        {t(model.navigation.error)}</Text></View>}
      <LoungeComposer direct={!!state.conversation} filesAvailable={state.attachmentsAvailable}
        key={`composer:${state.conversation}`} draftState={model.draftState} reply={model.draftState.draft.reply}
        viewportHeight={viewportHeight} composerRef={composer}
        onOverlayChange={model.setComposerOverlay}
        cancelReply={model.cancelReply}
        connected={state.status === 'connected' && !model.muted && (!state.conversation || state.directAvailable)}
        send={draft => controller.send({ ...draft, to: state.conversation || undefined })}
        onHistory={() => model.setHistory(true)} extraActions={close => <>
          <LoungeComposerAction icon="information-circle-outline" label={t('client.lounge.about')}
            onPress={() => { close(); model.setSheet('about'); }} />
          <LoungeComposerAction icon="person-circle-outline" label={t('client.lounge.avatarSettings')}
            onPress={() => { close(); model.setAvatar(true); }} />
          {contact && state.directAvailable && <LoungeComposerAction icon="ban-outline"
            label={t(state.blocked.includes(contact.user.id) ? 'client.lounge.unblockUser' : 'client.lounge.blockUser')}
            onPress={() => { close(); model.setBlocking(contact.user); }} />}
        </>} />
    </>}
    {model.sheet === 'members' && <LoungeMembers model={model} />}
    {model.sheet === 'new-chat' && <LoungeNewChat controller={controller} state={state}
      select={model.select} close={() => model.setSheet(undefined)} />}
    {model.sheet === 'about' && <LoungeAbout direct={!!contact} close={() => model.setSheet(undefined)} />}
    {model.history && <LoungeHistory active={active} controller={controller} close={() => model.setHistory(false)}
      mention={user => { model.setHistory(false); composer.current?.mention(user); }}
      reply={model.quote} direct={model.select} profile={model.setProfile} locate={model.locate}
      navigationError={model.navigation.error} />}
    {model.avatar && !model.profile && state.user && <LoungeAvatarSettings user={state.user} controller={controller}
      close={() => model.setAvatar(false)} />}
    {model.moderating && state.policy.moderator && <LoungeModeration user={model.moderating} controller={controller}
      close={() => model.setModerating(undefined)} />}
    {model.preview && <LoungePreview controller={controller} initial={model.preview}
      close={() => model.setPreview(undefined)} />}
    {model.blocking && <LoungeBlockDialog user={model.blocking} blocked={state.blocked.includes(model.blocking.id)}
      controller={controller} close={() => model.setBlocking(undefined)} />}
    <LoungeProfile model={model} controller={controller} />
    <LoungeDeleteDialog model={model} />
  </KeyboardAvoidingView></GestureHandlerRootView>;
}
