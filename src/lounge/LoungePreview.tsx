import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Modal } from '../components/Modal';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLoungeImageGallery, type LoungeGalleryProps } from '../../vendor/shared/lounge/useLoungeImageGallery';
import { ImageNavigation } from '../chat/ImageNavigation';
import { ImagePreviewKeys } from '../chat/ImagePreviewKeys';
import { useImageGestures } from '../chat/useImageGestures';
import { t } from '../i18n';

export function LoungePreview(props: LoungeGalleryProps) {
  const { close } = props;
  const image = useLoungeImageGallery(props);
  const { width, height } = useWindowDimensions();
  const { gesture, animatedStyle } = useImageGestures(close, `${image?.key}:${width}:${height}`);
  if (!image) return null;
  return <Modal animationType="fade" onRequestClose={close} statusBarStyle="light" navigationBarTranslucent>
    <GestureHandlerRootView style={styles.overlay}>
      <ImagePreviewKeys style={styles.overlay} navigation={image.navigation}>
        <GestureDetector gesture={gesture}>
          <View style={styles.stage} collapsable={false} onAccessibilityEscape={close}>
            <Animated.Image key={image.key} source={{ uri: image.uri }} accessibilityLabel={t('client.lounge.image')}
              accessibilityHint={t('client.mobile.tapToClosePinchToZoom')}
              accessibilityActions={[{ name: 'activate', label: t('client.mobile.closePreview') }]}
              onAccessibilityAction={close} resizeMode="contain" fadeDuration={0}
              style={[styles.image, animatedStyle]} />
          </View>
        </GestureDetector>
        <ImageNavigation navigation={image.navigation} />
        <SafeAreaView edges={['top', 'right']} pointerEvents="box-none" style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('client.lounge.backToChat')}
            style={styles.close} onPress={close}>
            <MaterialCommunityIcons name="close" size={24} color="#aaa" />
          </Pressable>
        </SafeAreaView>
      </ImagePreviewKeys>
    </GestureHandlerRootView>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#000' },
  stage: { ...StyleSheet.absoluteFillObject, overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  header: { alignItems: 'flex-end' },
  close: { width: 44, height: 44, borderRadius: 22, margin: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#282b2a' },
});
