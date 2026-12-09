import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatMailAttachmentSize, MAIL_ATTACHMENT_LIMITS } from '../../vendor/shared/mailbox/attachments';
import { t } from '../i18n';
import { MailButton } from './Controls';
import { chooseMailFiles, releaseMailFiles, type MailFile } from './attachments';
import { useMailStyles } from './styles';

export function mailFileError(error: unknown) {
  return error instanceof RangeError
    ? t('client.mail.attachmentLimit', { count: MAIL_ATTACHMENT_LIMITS.count, size: formatMailAttachmentSize(MAIL_ATTACHMENT_LIMITS.sendBytes) })
    : t('client.mail.attachmentReadFailed');
}
export function MailDraftFiles({ files, change, busy, setPicking, send }: {
  files: MailFile[]; change: (files: MailFile[]) => void; busy: boolean; setPicking: (value: boolean) => void;
  send: ReactNode;
}) {
  const styles = useMailStyles();
  const [error, setError] = useState('');
  const picking = useRef(false);
  const mounted = useRef(true);
  const selected = useRef(files);
  selected.current = files;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; releaseMailFiles(selected.current); }; }, []);
  async function pick() {
    if (busy || picking.current) return;
    picking.current = true; setPicking(true); setError('');
    try {
      const next = await chooseMailFiles(files);
      if (!mounted.current) releaseMailFiles(next);
      else if (next.length) change([...files, ...next]);
    } catch (error) { if (mounted.current) setError(mailFileError(error)); }
    finally { picking.current = false; if (mounted.current) setPicking(false); }
  }
  return <View style={styles.group}>
    {!!files.length && <Text accessibilityRole="header" style={styles.label}>{t('client.mail.attachments')}</Text>}
    {files.map((file, index) => <View key={file.uri + index} style={styles.attachment}>
      <Ionicons name="document-outline" size={20} color={styles.thumb.color} />
      <View style={styles.optionMain}>
        <Text style={styles.label} numberOfLines={2}>{file.name}</Text>
        <Text style={styles.caption}>{formatMailAttachmentSize(file.size)}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.mail.removeAttachment', { name: file.name })}
        disabled={busy} style={styles.iconButton} onPress={() => {
          releaseMailFiles([file]); change(files.filter((_, i) => i !== index)); setError('');
        }}>
        <Ionicons name="close-outline" size={19} color={styles.thumb.color} /></Pressable>
    </View>)}
    {!!error && <Text accessibilityRole="alert" style={[styles.muted, styles.dangerText]}>{error}</Text>}
    <View style={styles.attachmentActions}>
      <MailButton label={t('client.mail.addAttachments')} icon="attach-outline" quiet action={pick} disabled={busy} />
      {send}
    </View>
  </View>;
}
