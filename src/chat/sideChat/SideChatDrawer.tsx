import { useMemo } from 'react';
import { ActivityIndicator, Keyboard, Pressable, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { SideChatOptions } from '../../../vendor/shared/conversation/sideChat/protocol';
import { SideChatSessions } from '../../../vendor/shared/conversation/sideChat/session';
import { useSideChat, type SideChatControls, type SideChatView }
  from '../../../vendor/shared/conversation/sideChat/useSideChat';
import { ImageAiContext } from '../../../vendor/shared/chat/ImageAiContext';
import { BottomSheet } from '../../components/BottomSheet';
import { IndicatorScrollView } from '../../components/IndicatorScrollView';
import { t, useLanguage } from '../../i18n';
import { ChatImageContext } from '../ChatImage';
import { ChatImagePreviewProvider } from '../ChatImagePreview';
import { SideChatComposer } from './SideChatComposer';
import { SideChatMessages } from './SideChatMessages';
import { useSideStyles } from './styles';

export function SideChatDrawer({ options, visible, close }: {
  options: SideChatOptions; visible: boolean; close: () => void;
}) {
  const sessions = useMemo(() => new SideChatSessions(options.client), [options.client]);
  const id = options.parentId ?? '';
  if (!visible) return null;
  return <DrawerContent key={id} {...options} session={sessions.get(id)} visible close={close} />;
}

function HeaderActions({ chat }: { chat: SideChatControls }) {
  const styles = useSideStyles();
  if (chat.page === 'models') return null;
  const history = chat.busy || !chat.enabled;
  return <View style={styles.row}>
    {chat.page === 'chat' && <Pressable accessibilityRole="button" accessibilityLabel={t('client.sideChat.history')}
      disabled={history} accessibilityState={{ disabled: history }} style={[styles.icon, history && styles.disabled]}
      onPress={() => { Keyboard.dismiss(); chat.openHistory(); }}>
      <Ionicons name="time-outline" size={21} color={styles.muted.color} />
    </Pressable>}
    <Pressable accessibilityRole="button" accessibilityLabel={t('client.sideChat.new')}
      disabled={!chat.canStart} accessibilityState={{ disabled: !chat.canStart }}
      style={[styles.icon, !chat.canStart && styles.disabled]} onPress={() => chat.select()}>
      <Ionicons name="add-outline" size={23} color={styles.muted.color} />
    </Pressable>
  </View>;
}

function History({ chat }: { chat: SideChatControls }) {
  const styles = useSideStyles();
  const { entries, issue, loading, more } = chat.state;
  return <IndicatorScrollView label={t('client.sideChat.history')} fill thumbColor={styles.muted.color}>
    {entries.map(entry => {
      const current = entry.id === chat.sideId;
      return <Pressable key={entry.id} accessibilityRole="button" disabled={chat.busy || !chat.enabled}
        accessibilityState={{ selected: current }} style={[styles.entry, current && styles.selected]}
        onPress={() => chat.select(entry.id)}>
        <Ionicons name="chatbubble-outline" size={16} color={styles.muted.color} />
        <Text numberOfLines={1} style={styles.label}>{entry.name || t('client.sideChat.title')}</Text>
        <Text style={styles.meta}>{new Date(entry.updatedAt * 1000).toLocaleDateString()}</Text>
      </Pressable>;
    })}
    {!entries.length && !issue && !loading && <Text style={styles.status}>{t('client.sideChat.empty')}</Text>}
    {more && <Pressable accessibilityRole="button" disabled={chat.busy || !chat.enabled}
      onPress={() => void chat.session.list(more)}><Text style={styles.status}>{t('client.chat.loadMore')}</Text>
    </Pressable>}
  </IndicatorScrollView>;
}

function Models({ chat }: { chat: SideChatControls }) {
  const styles = useSideStyles();
  return <>
    {chat.searchable && <TextInput accessibilityLabel={t('client.chat.searchModels')}
      placeholder={t('client.chat.searchModels')} placeholderTextColor={styles.muted.color}
      style={styles.search} value={chat.search} onChangeText={chat.setSearch} />}
    <IndicatorScrollView label={t('client.shared.chooseModel')} fill thumbColor={styles.muted.color}>
      {chat.matches.map(model => {
        const current = chat.selection.model === model.model;
        return <Pressable key={model.model} accessibilityRole="button" accessibilityState={{ selected: current }}
          disabled={chat.busy || !chat.enabled} style={[styles.entry, current && styles.selected]}
          onPress={() => { Keyboard.dismiss(); chat.chooseModel(model); }}>
          <Text style={styles.label}>{model.displayName || model.model}</Text>
          {current && <Ionicons name="checkmark" size={18} color={styles.accent.color} />}
        </Pressable>;
      })}
      {!chat.matches.length && <Text style={styles.status}>{t('client.chat.noModelsFound')}</Text>}
    </IndicatorScrollView>
  </>;
}

function DrawerContent(props: SideChatView & { close: () => void }) {
  useLanguage();
  const { height } = useWindowDimensions();
  const styles = useSideStyles();
  const chat = useSideChat(props);
  const { loadImage, connected } = props;
  const preview = loadImage ? { threadId: chat.sideId ?? null, ready: connected, load: loadImage } : null;
  const pageTitle = chat.page === 'history' ? t('client.sideChat.history') : t('client.shared.chooseModel');
  const title = chat.page === 'chat' ? chat.title || t('client.sideChat.title') : pageTitle;
  const close = () => { Keyboard.dismiss(); props.close(); };
  return <BottomSheet visible fillHeight tall={height <= 340} fullWidthContent compactHeader truncateTitle title={title}
    onClose={close} onBack={chat.page === 'chat' ? undefined : chat.back} headerAction={<HeaderActions chat={chat} />}>
    {chat.page === 'history' && <History chat={chat} />}
    {chat.page === 'models' && <Models chat={chat} />}
    {chat.page === 'chat' && <ImageAiContext.Provider value={null}>
      <ChatImageContext.Provider value={preview}>
        <ChatImagePreviewProvider key={chat.sideId} turns={chat.state.messages?.turns}>
          <SideChatMessages chat={chat} />
        </ChatImagePreviewProvider>
      </ChatImageContext.Provider>
    </ImageAiContext.Provider>}
    {chat.state.loading && <ActivityIndicator color={styles.accent.color}
      accessibilityLabel={t('client.conversationWorkspace.loading')} />}
    {!!chat.problem && <View style={styles.issue}>
      <Text style={styles.error} accessibilityRole="alert">{t(chat.problem)}</Text>
      {chat.retry && <Pressable accessibilityRole="button" accessibilityLabel={t('client.notes.retry')}
        style={styles.icon} onPress={chat.retry}>
        <Ionicons name="refresh" size={18} color={styles.muted.color} />
      </Pressable>}
    </View>}
    {chat.page === 'chat' && <SideChatComposer chat={chat} options={props} />}
  </BottomSheet>;
}
