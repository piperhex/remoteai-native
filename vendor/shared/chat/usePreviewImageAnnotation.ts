import { useImageAnnotation } from './useImageAnnotation';
import { prepareImageEdit } from '../remote-chat/views/prepareImageEdit';

export function usePreviewImageAnnotation(load: () => Promise<string>, sourceKey?: string) {
  return useImageAnnotation(async mode => prepareImageEdit(await load(), mode), sourceKey);
}
