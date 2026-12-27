import { invoke, isDesktopApp, isHostedWebApp } from './localBackend';

/** Hosted pages ask their serving client to open links, so the visiting browser stays on its origin. */
export async function openExternalUrl(url: string): Promise<void> {
  if (isHostedWebApp) {
    await invoke<void>('hosted_open_url', { url });
  } else if (isDesktopApp) {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
