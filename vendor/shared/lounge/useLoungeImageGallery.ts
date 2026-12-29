import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ImageNavigation } from '../chat/ImageGallery';
import { historyKey } from './archive';
import type { LoungeController } from './controller';
import { adjacentLoungeImage, type LoungeImageSelection } from './imageGallery';

export interface LoungeGalleryProps {
  controller: LoungeController;
  initial: LoungeImageSelection;
  close: () => void;
}

function useNeighbor(controller: LoungeController, current: LoungeImageSelection | undefined,
  direction: keyof ImageNavigation, revision: string) {
  const [result, setResult] = useState<{ from: LoungeImageSelection; image?: LoungeImageSelection }>();
  useEffect(() => {
    if (!current) return;
    const missing = new Set<string>();
    let request: AbortController;
    const refresh = () => {
      request?.abort();
      missing.clear();
      request = new AbortController();
      const { signal } = request;
      const finish = (image?: LoungeImageSelection) => {
        if (!signal.aborted) setResult({ from: current, image });
      };
      // A local archive failure must leave the current preview and the other direction usable.
      void adjacentLoungeImage({ controller, current, direction, signal, missing }).then(finish, () => finish());
    };
    const unsubscribe = controller.attachments.onImageStored(id => { if (missing.has(id)) refresh(); });
    refresh();
    return () => { request.abort(); unsubscribe(); };
  }, [controller, current, direction, revision]);
  return current && result?.from === current && result.image && controller.retainsHistory(result.image.message)
    ? result.image : undefined;
}

export function useLoungeImageGallery({ initial, controller, close }: LoungeGalleryProps) {
  const [owner] = useState(controller);
  const [current, select] = useState(initial);
  const { messages, conversation, historyDeletionRevision } = useSyncExternalStore(
    controller.subscribe, controller.snapshot);
  // Text and delivery updates must not restart a search through years of archived messages.
  const revision = useMemo(() => {
    const pictures = messages.filter(message => (message.conversation ?? '') === conversation
      && (message.images.length || message.attachments?.some(file => file.kind === 'image')));
    return JSON.stringify([historyDeletionRevision, ...pictures.map(historyKey)]);
  }, [conversation, messages, historyDeletionRevision]);
  const valid = controller === owner && conversation === (current.message.conversation ?? '')
    && controller.retainsHistory(current.message);
  const previous = useNeighbor(controller, valid ? current : undefined, 'previous', revision);
  const next = useNeighbor(controller, valid ? current : undefined, 'next', revision);
  useEffect(() => { if (!valid) close(); }, [valid, close]);
  if (!valid) return;
  const navigation: ImageNavigation = {
    previous: previous && (() => select(previous)),
    next: next && (() => select(next)),
  };
  return { uri: current.uri, key: JSON.stringify([historyKey(current.message), current.slot]), navigation };
}
