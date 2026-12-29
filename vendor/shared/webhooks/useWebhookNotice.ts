import { useEffect, useState } from 'react';

export type WebhookEvent = 'webhook-message' | 'webhook-changed';
type Subscribe = (listener: (event: WebhookEvent) => void) => () => void;

const DISPLAY_MS = 5000;

export function useWebhookNotice(subscribe: Subscribe) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = subscribe(event => {
      if (event !== 'webhook-message') return;
      clearTimeout(timer);
      setVisible(true);
      timer = setTimeout(() => setVisible(false), DISPLAY_MS);
    });
    return () => { clearTimeout(timer); stop(); };
  }, [subscribe]);
  return visible;
}
