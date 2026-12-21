import { useCallback, useId, useLayoutEffect, useState, type RefObject } from 'react';
import { displayText as t } from '../localization/messages';
import type { FileSidebarState } from './FileSidebarButton';

export interface FileSidebar extends FileSidebarState {
  id: string;
  toggle(): void;
  closeFile?(): void;
}

export function useFileSidebar(mobile: boolean, selected: string | undefined, closeFile?: () => void) {
  const id = useId();
  const [expanded, setExpanded] = useState(true);
  const toggle = useCallback(() => setExpanded(open => !open), []);
  const available = !mobile && !!selected;
  // The welcome screen and the phone list must always have a way to open a file.
  useLayoutEffect(() => { if (!available) setExpanded(true); }, [available]);
  if (!available) return;
  const label = t(expanded ? 'client.library.collapseFileList' : 'client.library.expandFileList');
  return { id, expanded, label, toggle, closeFile };
}

/** Keep layout messages independent of document edits and the editor's save/close protocol. */
export function useFrameSidebar(frame: RefObject<HTMLIFrameElement>, control: FileSidebar | undefined, ready: boolean) {
  const { expanded, label, toggle } = control ?? {};
  useLayoutEffect(() => {
    const host = frame.current;
    if (!ready || !host) return;
    const sidebar = toggle && { expanded, label };
    host.contentWindow?.postMessage({ type: 'fileSidebar', sidebar }, '*');
    if (!toggle) return;
    const receive = (event: MessageEvent) => {
      if (event.source !== host.contentWindow || event.origin !== 'null' || !host.isConnected) return;
      if (event.data?.type === 'toggleFileSidebar') toggle();
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [frame, ready, expanded, label, toggle]);
}
