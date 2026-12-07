import { DESKTOP_SITE_WIDTH } from '../../vendor/shared/browser/siteMode';
import type { BrowserAgentProfile } from './browserAgentProfiles';

const COMPATIBILITY_MAJOR = '158';
type Device = { ios: boolean; tablet: boolean; osVersion: string; systemAgent?: string };

export function browserUserAgent(selected: string, profile: BrowserAgentProfile | undefined,
  desktop: boolean, device: Device) {
  if (profile) return desktop ? profile.desktop : profile.mobile;
  const mac = 'Macintosh; Intel Mac OS X 10_15_7';
  if (selected === 'system') {
    if (!desktop) return undefined;
    if (device.systemAgent) return desktopUserAgent(device.systemAgent);
    if (device.ios) return `Mozilla/5.0 (${mac}) AppleWebKit/605.1.15 (KHTML, like Gecko) Safari/605.1.15`;
    return undefined;
  }
  const major = device.systemAgent?.match(/\bChrome\/(\d+)/)?.[1] ?? COMPATIBILITY_MAJOR;
  if (device.ios && !desktop) {
    const model = device.tablet ? 'iPad; CPU OS' : 'iPhone; CPU iPhone OS';
    const os = device.osVersion.replace(/\./g, '_');
    return `Mozilla/5.0 (${model} ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) `
      + `CriOS/${major}.0.0.0 Mobile/15E148 Safari/604.1`;
  }
  const platform = desktop ? (device.ios ? mac : 'X11; Linux x86_64') : 'Linux; Android 10; K';
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 `
    + (desktop ? 'Safari/537.36' : 'Mobile Safari/537.36');
}

/** Retain the actual WebView engine/version while removing its mobile platform markers. */
export function desktopUserAgent(userAgent: string) {
  return userAgent.replace(/\([^)]*Android[^)]*\)/, '(X11; Linux x86_64)')
    .replace(/\([^)]*(?:iPhone|iPad)[^)]*\)/, '(Macintosh; Intel Mac OS X 10_15_7)')
    .replace(/\sMobile(?:\/[^\s]+)?/g, '').replace(/\sVersion\/[^\s]+/g, '');
}

export function desktopViewportScript(screenWidth: number, viewportWidth = DESKTOP_SITE_WIDTH, viewportHeight?: number) {
  const scale = Math.min(1, screenWidth / viewportWidth);
  return `(function () {
  function update() {
    if (!document.head) return;
    var viewport = document.querySelector('meta[name="viewport"]');
    if (!viewport) { viewport = document.createElement('meta'); viewport.name = 'viewport';
      document.head.appendChild(viewport); }
    var content = 'width=${viewportWidth}${viewportHeight ? ',height=' + viewportHeight : ''},initial-scale=${scale}';
    // Android preserves the old zoom on reload; constrain it for layout, then restore pinch zoom.
    var fitting = content + ',minimum-scale=${scale},maximum-scale=${scale}';
    viewport.content = fitting;
    setTimeout(function () { if (viewport.content === fitting) viewport.content = content; }, 300);
  }
  update(); document.addEventListener('DOMContentLoaded', update, { once: true });
})(); true;`;
}
