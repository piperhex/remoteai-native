import { useCallback, useState } from 'react';
import type { MapController } from './controller';
import type { MapFile } from './model';
import { previewMime } from './thumbnail';

interface Selection { files: MapFile[]; index: number }

export function useMapImageViewer(controller?: MapController) {
  const [selection, select] = useState<Selection>();
  const open = useCallback((id: string, file: MapFile) => {
    const files = controller?.topic(id)?.files?.filter(previewMime) ?? [];
    const index = files.indexOf(file);
    if (index !== -1) select({ files, index });
  }, [controller]);
  const close = useCallback(() => select(undefined), []);
  if (!selection || !controller) return { open };
  const { files, index } = selection;
  const file = files[index];
  const navigation = files.length > 1 ? {
    previous: index > 0 ? () => select({ files, index: index - 1 }) : undefined,
    next: index < files.length - 1 ? () => select({ files, index: index + 1 }) : undefined,
  } : undefined;
  return { open, current: { file, props: {
    description: file.name, thumbnail: controller.images.cached(file.hash), navigation, close,
  } } };
}
