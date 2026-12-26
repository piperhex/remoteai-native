import { createThemedStyles } from '../theme/styles';
import { t, useLanguage } from '../i18n';
import { createContext, useContext, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useChatImage, type ImagePreviewOptions } from '../../vendor/shared/remote-chat/client/useChatImage';
import { palette, useStyles } from './styles';
import { useChatImagePreview } from './ChatImagePreview';
import { NativeBrowserContext } from '../browser/context';
import { BottomSheet } from '../components/BottomSheet';
import { ContextPressable } from '../components/ContextPressable';
import { ImageViewer } from './ImageViewer';
import { fileResourceUrl } from '../../vendor/shared/file-preview/resourceAddress';

export const ChatImageContext = createContext<(ImagePreviewOptions & { standalone?: boolean }) | null>(null);
const PREVIEW_ASPECT_RATIO = 4 / 3;
const THUMBNAIL_SIZE = 120;

export function ChatImage({ source, description = t("client.chat.image"), sent = false, thumbnail = false }: {
  source?: string; description?: string; sent?: boolean; thumbnail?: boolean;
}) {
  const imageStyles = useImageStyles();
  const styles = useStyles();
  useLanguage();
  const context = useContext(ChatImageContext);
  const browser = useContext(NativeBrowserContext);
  const [menu, setMenu] = useState(false);
  const image = useChatImage(source, context);
  const [dimensions, setDimensions] = useState<{ key: string; ratio: number }>();
  const ratio = dimensions?.key === image.key ? dimensions.ratio : 1;
  const openPreview = useChatImagePreview();
  const openBrowser = () => {
    setMenu(false);
    browser?.openResource({ title: description,
      url: source && /^https?:\/\//i.test(source) ? source : fileResourceUrl(description),
      render: props => <ImageViewer {...props} embedded thumbnail={image.url} description={description}
        load={image.original} save={image.save} /> });
  };
  const previewReady = !image.failed && !image.loading && Boolean(image.url);
  // Full previews retain their measured frame; sent thumbnails fit within a compact height.
  return <GestureHandlerRootView style={[imageStyles.container, thumbnail && imageStyles.square,
    sent && imageStyles.sent, sent && { width: THUMBNAIL_SIZE * ratio, aspectRatio: ratio }]}>
    {image.failed && <View style={imageStyles.notice}>
      <Text style={styles.subtitle}>
        {context?.ready ? t("client.mobile.couldNotLoadImage", { value1: description }) : t("client.errors.connectToYourComputerToViewThisImage")}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t("client.mobile.reload", { value1: description })} onPress={image.retry}>
        <Text style={styles.buttonText}>{t("client.terminal.retry")}</Text>
      </Pressable>
    </View>}
    {!image.failed && !previewReady && <Text style={styles.status}>{t("client.chat.loadingImage")}</Text>}
    {previewReady && <ContextPressable style={StyleSheet.absoluteFill}
      title={t("client.chat.enlarge", { value1: description })}
      openMenu={browser?.openResource ? () => setMenu(true) : undefined}
      select={context?.standalone && browser?.openResource ? openBrowser : () => {
        if (image.url && source) openPreview({ source, thumbnail: image.url, description, options: context });
      }}>
      <Image key={image.key} source={{ uri: image.url }} accessibilityLabel={description}
        resizeMode="contain" fadeDuration={0} style={imageStyles.thumbnail} onError={image.fail}
        onLoad={sent ? ({ nativeEvent: { source: size } }) => {
          const nextRatio = size.width / size.height;
          if (Number.isFinite(nextRatio) && nextRatio > 0) setDimensions({ key: image.key, ratio: nextRatio });
        } : undefined} />
    </ContextPressable>}
    {menu && <BottomSheet visible title={description} maxWidth={400} onClose={() => setMenu(false)} actions={[
      { label: t('client.filePreview.openInBuiltInBrowser'), onPress: openBrowser },
    ]} />}
  </GestureHandlerRootView>;
}

const useImageStyles = createThemedStyles((color) => ({
  container: { width: '100%', aspectRatio: PREVIEW_ASPECT_RATIO, maxHeight: 420, marginVertical: 8,
    borderRadius: 12, backgroundColor: color(palette.pale, 'accentSoft'), alignItems: 'center', justifyContent: 'center',
    overflow: 'hidden' },
  sent: { maxHeight: THUMBNAIL_SIZE, maxWidth: '100%',
    marginVertical: 0, alignSelf: 'flex-start' },
  square: { width: THUMBNAIL_SIZE, aspectRatio: 1, maxWidth: '100%', marginVertical: 0 },
  thumbnail: { width: '100%', height: '100%' },
  notice: { maxWidth: 400, gap: 8, paddingVertical: 10 },
}));
