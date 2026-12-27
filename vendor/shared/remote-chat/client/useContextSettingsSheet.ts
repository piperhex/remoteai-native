import { useEffect, useState } from 'react';

const SAVED_NOTICE_MS = 3000;

/** Keep the confirmation visible in the parent settings sheet after the editor closes. */
export function useContextSettingsSheet(threadId: string | null, ready: boolean) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setOpen(false);
    setSaved(false);
  }, [threadId, ready]);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), SAVED_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [saved]);
  return {
    open, saved,
    show: () => { setSaved(false); setOpen(true); },
    close: () => setOpen(false),
    confirm: () => setSaved(true),
  };
}
