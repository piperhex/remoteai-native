import { useEffect, useRef, type RefObject } from 'react';
import { NativeModules, Platform, useWindowDimensions } from 'react-native';
import type { WebView } from 'react-native-webview';
import { useBrowserAgents } from './BrowserAgentContext';
import { browserUserAgent, desktopViewportScript } from './browserSiteMode';

export function useBrowserSiteMode(desktop: boolean, webview: RefObject<WebView | null>, visible: boolean) {
  const { width } = useWindowDimensions();
  const { profiles, selected } = useBrowserAgents();
  const userAgent = browserUserAgent(selected, profiles.find(p => p.id === selected), desktop, {
    ios: Platform.OS === 'ios', tablet: Platform.OS === 'ios' && Platform.isPad,
    osVersion: String(Platform.Version), systemAgent: NativeModules.BrowserData?.systemUserAgent,
  });
  const previous = useRef({ desktop, userAgent });
  useEffect(() => {
    if (!visible) return;
    if (previous.current.desktop !== desktop || previous.current.userAgent !== userAgent) webview.current?.reload();
    previous.current = { desktop, userAgent };
  }, [desktop, userAgent, visible, webview]);
  return { userAgent, script: desktop ? desktopViewportScript(width) : '' };
}
