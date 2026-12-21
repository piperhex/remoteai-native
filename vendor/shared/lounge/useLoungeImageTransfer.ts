import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LoungeAttachment } from './attachments';
import type { LoungeController } from './controller';
import type { LoungeMessage } from './types';

type Watch = ReturnType<LoungeController['attachments']['watchImage']>;
type Status = 'receiving' | 'cancelled' | 'failed' | 'ready';
const idle = () => () => {};

export function useLoungeImageTransfer(file: LoungeAttachment, message: LoungeMessage | undefined,
  controller: LoungeController) {
  const [uri, setUri] = useState('');
  const [status, setStatus] = useState<Status>('receiving');
  const [progress, setProgress] = useState(0);
  const active = useRef<Watch | undefined>(undefined);
  const subscribe = status === 'failed' ? controller.subscribe : idle;
  const connection = useSyncExternalStore(subscribe, () => {
    const state = controller.snapshot();
    if (state.status !== 'connected' || !state.attachmentsAvailable) return 'offline';
    if (message?.recipient && state.contacts.some(c => c.user.id === message.sender.id && c.online === true)) {
      return 'sender-online';
    }
    return 'connected';
  });
  const stored = !!message?.delivery?.imagesStored;
  const attempt = useRef({ connection, stored, grant: file.grant });
  const received = (value: string) => {
    if (active.current) return;
    setUri(value);
    setStatus('ready');
    if (message) controller.imageLoaded(message);
  };
  const download = () => {
    if (active.current) return;
    attempt.current = { connection, stored, grant: file.grant };
    setStatus('receiving');
    setProgress(0);
    const watch = controller.attachments.watchImage(file, message, setProgress);
    active.current = watch;
    void watch.result.then(value => {
      if (active.current !== watch) return;
      active.current = undefined;
      received(value);
    }, () => {
      if (active.current !== watch) return;
      active.current = undefined;
      setStatus('failed');
    });
  };
  const cancel = () => {
    active.current?.cancel();
    active.current = undefined;
    setStatus('cancelled');
  };
  useEffect(() => {
    setUri('');
    download();
    return () => {
      // Leaving the page detaches only the card. The delivery receipt still needs the background transfer.
      active.current?.release?.();
      active.current = undefined;
    };
  }, [controller, file.id]);
  useEffect(() => {
    if (status !== 'failed' || active.current) return;
    // History can render before login completes or before a background receipt saves the image.
    const last = attempt.current;
    const reconnected = connection !== 'offline' && last.connection === 'offline';
    const senderReturned = connection === 'sender-online' && last.connection !== 'sender-online';
    if (reconnected || senderReturned || stored && !last.stored || file.grant && file.grant !== last.grant) {
      download();
      return;
    }
    last.connection = connection;
    return controller.attachments.watchStoredImage(file.id, received);
  }, [controller, status, connection, stored, file.id, file.grant]);
  const label = progress ? 'client.lounge.fileProgress' : 'client.lounge.connecting';
  const thumbnail = controller.attachments.previews?.thumbnail(file, message);
  return { uri, thumbnail, busy: status === 'receiving', failed: status === 'failed',
    progress, label, download, cancel } as const;
}
