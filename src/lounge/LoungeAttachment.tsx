import type { LoungeMessage } from '../../vendor/shared/lounge/types';
import { Image, Pressable, Text, View } from 'react-native';
import type { LoungeAttachment as Attachment } from '../../vendor/shared/lounge/attachments';
import type { LoungeController } from '../../vendor/shared/lounge/controller';
import { attachmentSize } from '../../vendor/shared/lounge/filePresentation';
import { useLoungeImageTransfer } from '../../vendor/shared/lounge/useLoungeImageTransfer';
import { LoungeImage } from './LoungeImage';
import { useLoungeStyles } from './styles';
import { t } from '../i18n';
import { textMetrics } from '../theme/text';
import { LoungeFileCard } from './LoungeFileCard';

export function LoungeAttachment(props: {
  file: Attachment; message?: LoungeMessage; controller: LoungeController; preview: (uri: string) => void; onLoad?: () => void;
  onLongPress?: () => void;
}) {
  return props.file.kind === 'file' ? <LoungeFileCard {...props} /> : <ImageAttachment {...props} />;
}
function ImageAttachment({ file, message, controller, preview, onLoad, onLongPress }: {
  file: Attachment; message?: LoungeMessage; controller: LoungeController; preview: (uri: string) => void; onLoad?: () => void;
  onLongPress?: () => void;
}) {
  const styles = useLoungeStyles();
  const { uri, thumbnail, busy, failed, progress, label, download, cancel } =
    useLoungeImageTransfer(file, message, controller);
  if (uri) return <LoungeImage uri={uri} preview={preview} onLoad={onLoad} onLongPress={onLongPress} />;
  const percent = Math.round(progress * 100);
  const ratio = thumbnail && thumbnail.width / thumbnail.height;
  return <View style={{ width: thumbnail ? 180 : 210, maxWidth: '100%', flexShrink: 1 }}>
    {thumbnail && ratio ? <Image accessibilityLabel={t('client.lounge.image')} source={{ uri: thumbnail.uri }}
      resizeMode="contain" style={[styles.image, { width: Math.min(180, 140 * ratio), aspectRatio: ratio }]} />
      : <Pressable accessibilityRole="button" disabled={busy} onPress={download} onLongPress={onLongPress}>
      <Text style={styles.link}>{file.name}</Text>
      <Text style={styles.muted}>{attachmentSize(file.size)}</Text>
    </Pressable>}
    {busy && progress > 0 && <View accessibilityRole="progressbar" accessibilityLabel={t('client.lounge.receivingFile')}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{ marginTop: 6, borderRadius: 2, backgroundColor: styles.bubble.backgroundColor }}>
      <View style={{ width: `${percent}%`, height: 4, borderRadius: 2, backgroundColor: styles.link.color }} />
    </View>}
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <Text accessibilityRole={failed ? 'alert' : undefined} style={styles.muted}>
        {busy ? t(label, { percent }) : t(failed ? 'client.lounge.fileUnavailable' : 'client.lounge.fileOnlineHint')}
      </Text>
      <Pressable accessibilityRole="button" onPress={busy ? cancel : download}
        style={{ minHeight: 36, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' }}>
        <Text style={[styles.link, textMetrics(12, 19)]}>
          {t(busy ? 'client.lounge.cancel' : 'client.lounge.historyRetry')}
        </Text>
      </Pressable>
    </View>
  </View>;
}
