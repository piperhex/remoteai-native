import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MAX_IMAGES, MAX_TEXT, type LoungeDraft } from '../../vendor/shared/lounge/types';
import { displayText, t } from '../i18n';
import { useLoungeColor } from './theme';
import { LoungeFileButton } from './LoungeFileButton';
import { attachmentByteLimit } from '../../vendor/shared/lounge/attachments';
import { useLoungeAttachmentLimit } from '../../vendor/shared/lounge/useLoungeAttachmentLimit';
import { pickLoungeImages } from './images';
import { useLoungeStyles } from './styles';
import type { LoungeReply } from '../../vendor/shared/lounge/reply';
import { LoungeReplyPreview } from './LoungeReplyPreview';
import { useComposerDraft, type ComposerDraftState } from '../../vendor/shared/lounge/useComposerDraft';
import { LoungeSheet } from './LoungeSheet';
import { LoungeComposerAction } from './LoungeComposerAction';
import { LoungeEmojiPanel } from './LoungeEmojiPanel';
import { useLoungeEmoji } from './useLoungeEmoji';
import { LoungeImageAttachments } from './LoungeImageAttachments';
import { loungeMention, type LoungeComposerHandle } from '../../vendor/shared/lounge/mention';

export function LoungeComposer({ connected, send, onHistory, reply, cancelReply, draftState, extraActions,
  onOverlayChange, viewportHeight, composerRef, direct = false, filesAvailable = false }: {
  connected: boolean; send: (draft: LoungeDraft) => Promise<void>; onHistory: () => void;
  reply?: LoungeReply; cancelReply: (sent?: LoungeReply) => void;
  draftState: ComposerDraftState; extraActions: (close: () => void) => ReactNode;
  onOverlayChange: (open: boolean) => void;
  viewportHeight: number; direct?: boolean; filesAvailable?: boolean;
  composerRef?: Ref<LoungeComposerHandle>;
}) {
  const styles = useLoungeStyles();
  const imageLimit = useLoungeAttachmentLimit('image', direct);
  const color = useLoungeColor();
  const editor = useComposerDraft(draftState);
  const { text, setText, images, setImages, busy, failed } = editor;
  const [processing, setProcessing] = useState(false);
  const [extras, setExtras] = useState(false);
  const [editingImage, setEditingImage] = useState(false);
  useEffect(() => {
    onOverlayChange(extras || editingImage);
    return () => onOverlayChange(false);
  }, [extras, editingImage, onOverlayChange]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(false);
  const adding = useRef(false);
  const input = useRef<TextInput>(null);
  const emoji = useLoungeEmoji({ input, text, setText, viewportHeight });
  useImperativeHandle(composerRef, () => ({ mention: user => {
    setExtras(false); emoji.close(); emoji.insert(loungeMention(user));
    requestAnimationFrame(() => input.current?.focus());
  } }));
  useEffect(() => { if (reply) input.current?.focus(); }, [reply]);
  const addImages = async () => {
    if (adding.current || busy || editingImage) return;
    if (images.length >= MAX_IMAGES) { setError('client.lounge.tooManyImages'); return; }
    adding.current = true; setProcessing(true); setError('');
    try {
      const result = await pickLoungeImages({ remaining: MAX_IMAGES - images.length,
        maxBytes: attachmentByteLimit('image', direct) });
      setImages(current => [...current, ...result.images]); setNotice(result.flattened);
    } catch (failure) {
      setError(failure instanceof Error && failure.message.startsWith('client.lounge.')
        ? failure.message : 'client.lounge.imageFailed');
    } finally { adding.current = false; setProcessing(false); }
  };
  const disabled = !connected || busy || processing || editingImage;
  const sendDisabled = disabled || !text.trim() && !images.length;
  const alert = error || editor.error;
  const submit = async (retry = false) => {
    if (disabled || adding.current) return;
    if (!retry && [...text].length > MAX_TEXT) { setError('client.lounge.tooLong'); return; }
    setError('');
    if (await editor.submit(send, retry, reply)) setNotice(false);
  };
  return <View style={styles.composer}>
    {reply && <LoungeReplyPreview reply={reply} cancel={() => cancelReply()} />}
    <LoungeImageAttachments maxBytes={imageLimit} images={images} setImages={setImages}
      disabled={busy || processing} onEditingChange={setEditingImage} onAdd={addImages} />
    <View style={styles.toolbar}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.lounge.emoji')}
        accessibilityState={{ expanded: emoji.open }} disabled={busy} style={styles.iconButton} onPress={emoji.toggle}>
        <Ionicons name={emoji.open ? 'keypad-outline' : 'happy-outline'} size={24}
          color={emoji.open ? color('#456c96', 'info') : color('#687c89', 'muted')} /></Pressable>
    <TextInput ref={input} multiline value={text} onChangeText={setText}
      selection={emoji.selection} onFocus={emoji.close}
      style={styles.input}
      onSelectionChange={event => emoji.changeSelection(event.nativeEvent.selection)}
      accessibilityLabel={t('client.lounge.message')} placeholder={t('client.lounge.mobilePlaceholder')}
      placeholderTextColor={color('#838892', 'muted')} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.lounge.more')} style={styles.iconButton}
        onPress={() => { emoji.close(); Keyboard.dismiss(); setExtras(true); }}>
        <Ionicons name="add" size={24} color={color('#687c89', 'muted')} /></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t(busy ? 'client.lounge.sending' : 'client.lounge.send')}
        onPress={() => void submit()}
        disabled={sendDisabled} style={[styles.send, sendDisabled && styles.disabled]}>
        <Ionicons name="arrow-up" size={22} color={color('#fff', 'canvas')} /></Pressable>
    </View>
    {processing && <Text style={styles.muted}>{t('client.lounge.preparingImage')}</Text>}
    {!!alert && <Text accessibilityRole="alert" style={styles.error}>{displayText(alert)}</Text>}
    {failed && <View style={styles.failedDraft}>
      <Text style={[styles.muted, styles.spacer]} numberOfLines={1}>
        {failed.text.trim() || t('client.lounge.quotedImages', { count: failed.images.length })}</Text>
      <Pressable accessibilityRole="button" disabled={disabled} style={[styles.iconButton, disabled && styles.disabled]}
        onPress={() => void submit(true)}><Text style={styles.link}>{t('client.lounge.historyRetry')}</Text></Pressable>
      <Pressable accessibilityRole="button" style={styles.iconButton} onPress={editor.dismiss}>
        <Text style={styles.link}>{t('client.lounge.cancel')}</Text></Pressable>
    </View>}
    {notice && <Text style={styles.muted}>{t('client.lounge.stillImage')}</Text>}
    {emoji.open && <LoungeEmojiPanel height={emoji.panelHeight} insert={emoji.insert} />}
    {extras && <LoungeSheet title={t('client.lounge.more')} close={() => setExtras(false)} actions>
      <View style={styles.extraActions}>
        {direct && filesAvailable && <LoungeFileButton send={send} disabled={!connected || busy}
          close={() => setExtras(false)} />}
        <LoungeComposerAction icon="image-outline" label={t('client.lounge.addImage')}
          hint={t('client.lounge.mobileImageHint', { size: imageLimit / 1024 / 1024 })}
          disabled={busy || processing} onPress={() => { setExtras(false); void addImages(); }} />
        <LoungeComposerAction icon="time-outline" label={t('client.lounge.history')}
          onPress={() => { setExtras(false); onHistory(); }} />
        {extraActions(() => setExtras(false))}
      </View>
    </LoungeSheet>}
  </View>;
}
