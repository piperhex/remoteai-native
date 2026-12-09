import { Feather } from '@expo/vector-icons';
import { Pressable, Text, TextInput, View } from 'react-native';
import { t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { useThemeColor } from '../theme/store';
import { textMetrics } from '../theme/text';
import { itemImageSources } from '../../vendor/shared/chat/imageSources';
import { messageReferences } from '../../vendor/shared/chat/messageReferences';
import { useMobileMessageEdit, type MobileMessageProps } from '../../vendor/shared/remote-chat/client/mobileMessageEdit';
import { ChatImage } from './ChatImage';
import { ChatMessage } from './ChatMessage';
import { ChatMessageReferences } from './ChatMessageReferences';
import { palette, useStyles } from './styles';

function Action({ icon, label, disabled, press }: {
  icon: 'edit-2' | 'x' | 'arrow-up'; label: string; disabled: boolean; press: () => void;
}) {
  const color = useThemeColor();
  const styles = useEditStyles();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    disabled={disabled} onPress={press} style={({ pressed }) => [styles.action, (disabled || pressed) && styles.muted]}>
    <Feather name={icon} size={16} color={color(palette.muted, 'muted')} />
  </Pressable>;
}

export function MobileUserMessage(props: MobileMessageProps & { onOpen: (id: string) => void }) {
  useLanguage();
  const edit = useMobileMessageEdit(props);
  const styles = useStyles();
  const local = useEditStyles();
  if (!edit.draft || !edit.source) return <>
    <ChatMessage item={props.item} onOpen={props.onOpen} copyText={edit.copyText}
      editAction={props.target && <Action icon="edit-2" label={t('client.workspaceActions.editMessage')}
        disabled={edit.disabled} press={edit.start} />} />
    {edit.loadFailed && <Text accessibilityRole="alert" style={[styles.error, local.error]}>
      {t('client.chat.couldNotLoadSelectToRetry')}</Text>}
  </>;
  const images = itemImageSources(edit.source);
  return <View style={local.wrap}>
    <View style={[styles.userMessage, local.editor]}>
      <ChatMessageReferences references={messageReferences(edit.source)} />
      <TextInput autoFocus multiline underlineColorAndroid="transparent"
        accessibilityLabel={t('client.conversation.editMessage')} editable={!edit.disabled}
        value={edit.draft.text} onChangeText={edit.setText} style={[styles.input, local.input]} />
      {!!images.length && <View style={local.images}>
        {images.map((source, index) => <ChatImage key={index} source={source} sent />)}
      </View>}
    </View>
    <View style={local.actions}>
      <Action icon="x" label={t('client.workspaceActions.cancelEditing')} disabled={edit.pending} press={edit.cancel} />
      <Action icon="arrow-up" label={t('client.conversation.sent')}
        disabled={edit.disabled || !edit.draft.text.trim()} press={edit.send} />
    </View>
  </View>;
}

const useEditStyles = createThemedStyles(color => ({
  wrap: { alignItems: 'flex-end' },
  editor: { width: '90%', gap: 8, borderWidth: 1, borderColor: color(palette.green, 'accent') },
  input: { minHeight: 72, maxHeight: 180, paddingHorizontal: 0, paddingVertical: 0 },
  error: textMetrics(12, 18),
  images: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row' },
  action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  muted: { opacity: 0.4 },
}));
