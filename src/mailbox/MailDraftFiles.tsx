import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatMailAttachmentSize, MAIL_ATTACHMENT_LIMITS } from '../../vendor/shared/mailbox/attachments';
import { t } from '../i18n';
import { chooseMailFiles, releaseMailFiles, type MailFile } from './attachments';
import { useMailStyles } from './styles';

export function mailFileError(error: unknown) {
  return error instanceof RangeError
    ? t('client.mail.attachmentLimit', { count: MAIL_ATTACHMENT_LIMITS.count, size: formatMailAttachmentSize(MAIL_ATTACHMENT_LIMITS.sendBytes) })
    : t('client.mail.attachmentReadFailed');
}
export function useDraftAttachments() {
  const [files, change] = useState<MailFile[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState('');
  const picking = useRef(false);
  const mounted = useRef(true);
  const selected = useRef(files);
  selected.current = files;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; releaseMailFiles(selected.current); }; }, []);
  async function pick() {
    if (picking.current) return;
    picking.current = true; setChoosing(true); setError('');
    try {
      const next = await chooseMailFiles(files);
      if (!mounted.current) releaseMailFiles(next);
      else if (next.length) change([...files, ...next]);
    } catch (error) { if (mounted.current) setError(mailFileError(error)); }
    finally { picking.current = false; if (mounted.current) setChoosing(false); }
  }
  const remove = (index: number) => {
    releaseMailFiles([files[index]]); change(files.filter((_, i) => i !== index)); setError('');
  };
  return { files, choosing, error, pick, remove };
}

export function MailDraftFiles({ files, remove, busy }: {
  files: MailFile[]; remove: (index: number) => void; busy: boolean;
}) {
  const styles = useMailStyles();
  if (!files.length) return null;
  return <View style={styles.group}>
    <Text accessibilityRole="header" style={styles.label}>{t('client.mail.attachments')}</Text>
    {files.map((file, index) => <View key={file.uri + index} style={styles.attachment}>
      <Ionicons name="document-outline" size={20} color={styles.thumb.color} />
      <View style={styles.optionMain}>
        <Text style={styles.label} numberOfLines={2}>{file.name}</Text>
        <Text style={styles.caption}>{formatMailAttachmentSize(file.size)}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.mail.removeAttachment', { name: file.name })}
        disabled={busy} style={styles.iconButton} onPress={() => remove(index)}>
        <Ionicons name="close-outline" size={19} color={styles.thumb.color} /></Pressable>
    </View>)}
  </View>;
}
