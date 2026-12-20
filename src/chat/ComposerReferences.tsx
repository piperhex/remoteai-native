import { textMetrics } from '../theme/text';
import { createThemedStyles } from '../theme/styles';
import { useThemeColor } from '../theme/store';
import { t, useLanguage } from '../i18n';
import { useRef } from 'react';
import Feather from '@expo/vector-icons/Feather';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { AttachmentReference } from '../../vendor/shared/conversation/attachmentTypes';
import { itemUploadProgress, type UploadProgress } from '../../vendor/shared/remote-chat/uploadProgress';
import { ComposerUploadProgress } from './ComposerUploadProgress';
import { SshIcon } from '../ssh/SshIcon';

const referenceIcons = { file: 'file-text', folder: 'folder', plugin: 'box',
  conversation: 'message-square', coze: 'git-branch', computer: 'monitor',
} as const satisfies Record<Exclude<AttachmentReference['kind'], 'ssh'>, string>;
const referencePrefix = { file: '', folder: '', plugin: '', conversation: '@', coze: '!', ssh: '#', computer: '#@',
} as const satisfies Record<AttachmentReference['kind'], string>;

export function ComposerReferences({ items, disabled, remove, upload, reconnecting }: {
  items: AttachmentReference[]; disabled: boolean; remove: (item: AttachmentReference) => void;
  upload?: UploadProgress; reconnecting?: boolean;
}) {
  const referenceStyles = useReferenceStyles();
  const color = useThemeColor();
  useLanguage();
  const list = useRef<ScrollView>(null);
  if (!items.length) return null;
  return <ScrollView ref={list} horizontal keyboardShouldPersistTaps="always"
    onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
    contentContainerStyle={referenceStyles.list}>
    {items.map((item, index) => <View key={`${item.path}:${index}`} style={referenceStyles.item}>
      {item.kind === 'ssh' ? <SshIcon size={18} color={color('#555', 'ink')} />
        : <Feather name={item.devicePlatform === 'android' ? 'smartphone' : referenceIcons[item.kind]}
          size={18} color={color('#555', 'ink')} />}
      <Text numberOfLines={1} style={referenceStyles.name}>{referencePrefix[item.kind]}{item.name}</Text>
      {!!item.data && <ComposerUploadProgress inline progress={itemUploadProgress(upload, 'attachment', index)}
        reconnecting={reconnecting} />}
      <Pressable accessibilityRole="button"
        accessibilityLabel={item.kind === 'conversation' ? t("client.nativeChat.removeConversationReference", { value1: item.name })
          : t("client.nativeChat.removeAttachment", { value1: item.name })}
        disabled={disabled} onPress={() => remove(item)} hitSlop={8} style={referenceStyles.remove}>
        <Feather name="x" size={16} color={color("#666", 'ink')} />
      </Pressable>
    </View>)}
  </ScrollView>;
}

const useReferenceStyles = createThemedStyles((color) => ({
  list: { gap: 8, padding: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingVertical: 6,
    borderRadius: 12, backgroundColor: color('#f3f3f3', 'canvas'), maxWidth: 260 },
  name: { color: color('#222', 'ink'), ...textMetrics(13, 20), flexShrink: 1 },
  remove: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
}));
