import { useRef } from 'react';
import {
  ActivityIndicator, Image, Keyboard, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { SideChatOptions } from '../../../vendor/shared/conversation/sideChat/protocol';
import type { SideChatControls } from '../../../vendor/shared/conversation/sideChat/useSideChat';
import { ChatImageError, draftImage } from '../../../vendor/shared/remote-chat/attachments';
import { ImagePolicyError } from '../../../vendor/shared/remote-chat/compressImage';
import { t } from '../../i18n';
import { preparePhoto, selectPhotos } from '../chatPhotos';
import { ComposerDictation } from '../dictation/ComposerDictation';
import { SideChatModelPicker } from './SideChatModelPicker';
import { useSideStyles } from './styles';

interface Props { chat: SideChatControls; options: SideChatOptions }

async function pickPhotos(remaining: number, mode: SideChatOptions['mode']) {
  const result = await selectPhotos('library', remaining);
  if (result.canceled) return [];
  try {
    const images = [];
    for (const asset of result.assets) {
      const photo = await preparePhoto(asset, mode);
      images.push(draftImage(photo.dataUrl, mode));
    }
    return images;
  } catch (error) {
    if (error instanceof ImagePolicyError) throw new ChatImageError(error.message);
    throw error;
  }
}

function Attachments({ chat, compact }: Pick<Props, 'chat'> & { compact: boolean }) {
  const styles = useSideStyles();
  if (!chat.state.images.length) return null;
  return <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
    contentContainerStyle={styles.previews} style={[styles.strip, compact && styles.compactStrip]}>
    {chat.state.images.map(({ id, url }, index) => <View key={id}>
      <Image source={{ uri: url }} style={styles.thumbnail}
        accessibilityLabel={t('client.chat.attachedImage', { value1: index + 1 })} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.chat.removeImage', { value1: index + 1 })}
        style={styles.remove} disabled={chat.state.sending} hitSlop={5} onPress={() => chat.removeImage(id)}>
        <Ionicons name="close" size={15} color="white" />
      </Pressable>
    </View>)}
  </ScrollView>;
}

function InputActions({ options, chat, focus }: Props & { focus: () => void }) {
  const styles = useSideStyles();
  const { sending, stopping } = chat.state;
  const disabled = chat.running ? stopping || !options.connected : !chat.canSend;
  return <View style={styles.row}>
    {options.enhanced === false ? <View style={styles.fill} /> : <>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.lounge.addImage')}
        accessibilityState={{ disabled: !chat.canPick, busy: chat.picking }} disabled={!chat.canPick}
        style={[styles.icon, !chat.canPick && styles.disabled]}
        onPress={() => { Keyboard.dismiss(); void chat.pick(count => pickPhotos(count, options.mode)); }}>
        {chat.picking ? <ActivityIndicator color={styles.muted.color} />
          : <Ionicons name="image-outline" size={20} color={styles.muted.color} />}
      </Pressable>
      <SideChatModelPicker key={chat.sideId} chat={chat} />
    </>}
    {chat.voice && <ComposerDictation key={'voice-' + chat.sideId} {...chat.voice} inline visible
      onText={text => { chat.voice?.onText(text); requestAnimationFrame(focus); }} />}
    <Pressable accessibilityRole="button" disabled={disabled}
      accessibilityState={{ disabled, busy: sending || stopping }}
      accessibilityLabel={t(chat.running ? 'client.sideChat.stop' : 'client.sideChat.send')}
      style={[styles.send, disabled && styles.inactive]}
      onPress={() => { if (chat.running) void chat.session.stop(); else chat.send(); }}>
      {sending || stopping ? <ActivityIndicator color={styles.muted.color} />
        : <Ionicons name={chat.running ? 'square' : 'arrow-up'} size={chat.running ? 14 : 21}
          color={disabled ? styles.muted.color : 'white'} />}
    </Pressable>
  </View>;
}

export function SideChatComposer(props: Props) {
  const { chat } = props;
  const input = useRef<TextInput>(null);
  const styles = useSideStyles();
  const { width, height, fontScale } = useWindowDimensions();
  const compact = width > height && height <= 420;
  return <>
    {!!chat.imageIssue && <Text accessibilityRole="alert" style={styles.error}>{chat.imageIssue}</Text>}
    <View style={[styles.composer, compact && styles.landscape]}>
      <Attachments chat={chat} compact={compact} />
      <View style={[styles.inputGroup, compact && styles.fill]}>
        <TextInput ref={input} multiline style={[styles.textarea, compact && { maxHeight: 44 * fontScale + 8 }]}
          accessibilityLabel={t('client.sideChat.placeholder')}
          placeholder={t('client.sideChat.placeholder')} placeholderTextColor={styles.muted.color}
          editable={chat.enabled && !chat.state.sending} value={chat.state.draft} onChangeText={chat.session.draft} />
        <InputActions {...props} focus={() => input.current?.focus()} />
      </View>
    </View>
  </>;
}
