import { useRef } from 'react';
import type { BrowserFileAddress } from '../../../vendor/shared/file-preview/resourceAddress';
import type { NativeBrowserResource } from '../../browser/browserTabs';

export interface BrowserFiles {
  create: (file: BrowserFileAddress) => NativeBrowserResource;
  select: (resource: NativeBrowserResource) => void;
}

/** Only pasted files belong to this history. Other resources can own live clients or disposable downloads. */
export function useBrowserFiles(files: BrowserFiles | undefined, resource: NativeBrowserResource | undefined,
  display: (url: string) => void) {
  const history = useRef({ entries: [] as NativeBrowserResource[], index: -1 }).current;
  const current = history.entries[history.index] === resource;
  const back = current && history.index > 0;
  const forward = current && history.index + 1 < history.entries.length;
  const select = (index: number) => {
    history.index = index;
    const next = history.entries[index];
    files?.select(next);
    display(next.url);
  };
  const replace = (proceed: () => void) => {
    if (resource?.beforeDiscard) resource.beforeDiscard(proceed);
    else proceed();
  };
  return { back, forward,
    open: files && ((file: BrowserFileAddress, append: boolean) => replace(() => {
      const previous = append && current ? history.entries.slice(0, history.index + 1) : [];
      const cached = previous.find(entry => entry.url === file.url.href);
      history.entries = [...previous, cached ?? files.create(file)];
      select(previous.length);
    })),
    move: (action: 'goBack' | 'goForward' | 'reload') => {
      if (action === 'goBack' && back) replace(() => select(history.index - 1));
      else if (action === 'goForward' && forward) replace(() => select(history.index + 1));
      else return false;
      return true;
    },
    leave: () => { history.entries.length = history.index + 1; },
  };
}
