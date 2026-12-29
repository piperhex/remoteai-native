import { requireNativeComponent, type NativeSyntheticEvent, type ViewProps } from 'react-native';
import type { ImageNavigation } from '../../vendor/shared/chat/ImageGallery';

type PageEvent = NativeSyntheticEvent<{ direction: 'previous' | 'next' }>;
const PreviewKeyView = requireNativeComponent<ViewProps & { onImagePage: (event: PageEvent) => void }>(
  'ImagePreviewKeys',
);

/** Keep hardware key handling inside the preview modal, away from the underlying composer. */
export function ImagePreviewKeys({ navigation, ...props }: ViewProps & { navigation: ImageNavigation }) {
  return <PreviewKeyView {...props} onImagePage={({ nativeEvent }) => navigation[nativeEvent.direction]?.()} />;
}
