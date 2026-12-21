import { useLayoutEffect, useRef } from 'react';
import { useFrameStartup } from '../file-preview/useFrameStartup';
import type { WorkbookEditorView } from './useWorkbookPreview';

/** Time out the editor handshake separately from parsing a potentially large workbook. */
export function useEditorStartup(library: WorkbookEditorView['library']) {
  const { phase, ready, waitForReply, retry } = useFrameStartup();
  const preloadFailed = useRef(false);
  const current = library.current;
  useLayoutEffect(() => {
    if (phase !== 'failed') return;
    // A failed background preload must not consume the user's first attempt to open a file.
    if (!current) preloadFailed.current = true;
    else if (preloadFailed.current) {
      preloadFailed.current = false;
      retry();
    } else library.editorUnavailable();
  }, [library, phase, current, retry]);
  return { phase, ready, waitForReply };
}
