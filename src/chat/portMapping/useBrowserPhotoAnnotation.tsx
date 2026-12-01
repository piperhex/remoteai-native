import { useEffect, type RefObject } from 'react';
import type { View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { useImageAnnotation } from '../../../vendor/shared/chat/useImageAnnotation';
import { Toast } from '../../components/AppToast';
import { t } from '../../i18n';
import { ChatPhotoEditor } from '../ChatPhotoEditor';
import { prepareImageEdit } from '../prepareImageEdit';

export function useBrowserPhotoAnnotation(page: RefObject<View | null>, visibleUrl: string | undefined, referenced?: () => void) {
  const active = visibleUrl !== undefined;
  const annotation = useImageAnnotation(async () => {
    if (!page.current || !active) throw new Error('Page unavailable');
    const data = await captureRef(page, { format: 'png', result: 'base64' });
    return prepareImageEdit(`data:image/png;base64,${data}`);
  }, visibleUrl);
  useEffect(() => {
    if (annotation.failed) Toast.fail(t('client.remoteHostMessages.unableToCaptureTheScreenRightNow'));
  }, [annotation.failed]);
  const editor = active && annotation.editing && <ChatPhotoEditor mode={annotation.editing.mode}
    photo={{ dataUrl: annotation.editing.source }} close={annotation.cancel}
    save={url => { annotation.save(url); referenced?.(); }} />;
  return { open: annotation.open, enabled: active && annotation.available && !annotation.busy, editor };
}
