import { createContext, useContext, type ReactNode } from 'react';

const CloseTabContext = createContext<(() => void) | undefined>(undefined);

function closeOnShortcut(event: KeyboardEvent, close?: () => void) {
  if (!close || !event.isTrusted || event.defaultPrevented || !event.ctrlKey || event.shiftKey || event.altKey
    || event.metaKey || event.key.toLowerCase() !== 'w') return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) close();
}

export function BrowserCloseShortcut({ close, children }: { close?: () => void; children: ReactNode }) {
  return <CloseTabContext.Provider value={close}>
    <div style={{ display: 'contents' }} onKeyDownCapture={event => closeOnShortcut(event.nativeEvent, close)}>
      {children}
    </div>
  </CloseTabContext.Provider>;
}

export function useFrameCloseShortcut() {
  const close = useContext(CloseTabContext);
  return (event: KeyboardEvent) => closeOnShortcut(event, close);
}
