import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { ConfigProvider } from 'antd';
import { nativePopupStore } from './nativePopup';

const BrowserOverlayContext = createContext<HTMLElement | null>(null);
export const useBrowserOverlay = () => useContext(BrowserOverlayContext);
const BrowserOwnerContext = createContext<Document | undefined>(undefined);
export const useBrowserOwner = () => useContext(BrowserOwnerContext) ?? document;

/** React portals preserve the owner's stores, theme and callbacks across the trusted native popup. */
export function BrowserOverlayProvider({ children, popupDocument }: { children: ReactNode; popupDocument?: Document }) {
  const store = nativePopupStore(popupDocument?.defaultView ?? window);
  const container = useSyncExternalStore(store.subscribe, store.snapshot, () => null);
  const parent = container ?? popupDocument?.body;
  return <BrowserOwnerContext.Provider value={popupDocument}><BrowserOverlayContext.Provider value={container}>
    <ConfigProvider getPopupContainer={parent ? () => parent : undefined}>{children}</ConfigProvider>
  </BrowserOverlayContext.Provider></BrowserOwnerContext.Provider>;
}
