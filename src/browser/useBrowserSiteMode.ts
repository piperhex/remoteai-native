import { useEffect, useRef, type RefObject } from 'react';
import { NativeModules, Platform, useWindowDimensions } from 'react-native';
import type { WebView } from 'react-native-webview';
import { useBrowserAgents } from './BrowserAgentContext';
import { browserUserAgent, desktopViewportScript } from './browserSiteMode';
import { pageEnvironmentScript } from './managedBrowserPage';

export function useBrowserSiteMode(desktop: boolean, webview: RefObject<WebView | null>, visible: boolean) {
  const { width } = useWindowDimensions();
  const { profiles, selected, network, awaitingProfile } = useBrowserAgents();
  const profile = profiles.find(p => p.id === selected);
  const env = profile?.environment;
  const device = desktop ? env?.desktop : env?.mobile;
  const viewport = device?.viewport;
  const userAgent = browserUserAgent(selected, profile, desktop, {
    ios: Platform.OS === 'ios', tablet: Platform.OS === 'ios' && Platform.isPad,
    osVersion: String(Platform.Version), systemAgent: NativeModules.BrowserData?.systemUserAgent,
  });
  const previous = useRef({ desktop, userAgent });
  useEffect(() => {
    if (!visible) return;
    if (previous.current.desktop !== desktop || previous.current.userAgent !== userAgent) webview.current?.reload();
    previous.current = { desktop, userAgent };
  }, [desktop, userAgent, visible, webview]);
  return { userAgent, profile, ready: network.ready && !awaitingProfile, failed: network.failed,
    script: pageEnvironmentScript(device, env?.language) + (viewport?.width || desktop
      ? desktopViewportScript(width, viewport?.width || undefined, viewport?.height) : '') };
}
