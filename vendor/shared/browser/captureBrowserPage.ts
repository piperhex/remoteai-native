import { invoke, isTauri } from '@tauri-apps/api/core';
import type { BrowserClient } from './automation';
import type { BrowserTab } from '../provider-market/browserState';

interface PageImage { mimeType: string; data: string }
type CroppableTrack = MediaStreamTrack & { cropTo: (target: object) => Promise<void> };

async function captureSharedRegion(element: HTMLElement) {
  const crop = (window as Window & { CropTarget?: { fromElement: (element: Element) => Promise<object> } }).CropTarget;
  if (!crop || !navigator.mediaDevices?.getDisplayMedia) throw new Error('Page capture unavailable');
  const options: DisplayMediaStreamOptions & { preferCurrentTab: boolean } = {
    video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true,
  };
  const stream = await navigator.mediaDevices.getDisplayMedia(options);
  const video = document.createElement('video');
  try {
    const track = stream.getVideoTracks()[0] as CroppableTrack;
    // Only a track successfully cropped to this page can be read into the draft.
    await track.cropTo(await crop.fromElement(element));
    video.muted = true; video.srcObject = stream;
    await video.play();
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context || !canvas.width || !canvas.height) throw new Error('Empty page capture');
    context.drawImage(video, 0, 0);
    return canvas.toDataURL('image/png');
  } finally { stream.getTracks().forEach(track => track.stop()); video.srcObject = null; }
}

async function captureDocument(page: HTMLElement) {
  const frame = [...page.querySelectorAll('iframe')].find(element => element.getClientRects().length > 0);
  const doc = frame?.contentDocument;
  if (frame && !doc) return captureSharedRegion(frame);
  const target = doc?.documentElement ?? page;
  const viewport = doc?.defaultView;
  const { default: render } = await import('html2canvas');
  const canvas = await render(target, {
    useCORS: true, logging: false,
    width: viewport?.innerWidth ?? page.clientWidth, height: viewport?.innerHeight ?? page.clientHeight,
    x: viewport?.scrollX, y: viewport?.scrollY,
    ignoreElements: element => element.classList.contains('browser-home-covered'),
  });
  return canvas.toDataURL('image/png');
}

export async function captureBrowserPage(page: HTMLElement, tab: BrowserTab, client: BrowserClient) {
  const visibleSurface = page.querySelector('.browser-tab-canvas:not(.browser-home-covered) [data-page-capture]');
  const kind = visibleSurface?.getAttribute('data-page-capture');
  const displayed = visibleSurface?.querySelector<HTMLImageElement>('.native-browser-overlay-preview, .website-browser-stream');
  if (displayed?.complete && displayed.naturalWidth && displayed.src.startsWith('data:image/')) return displayed.src;
  let image: PageImage | undefined;
  if (kind === 'managed' && tab.automationThread) {
    const reply = await (tab.automationClient ?? client).request({ threadId: tab.automationThread, tabId: tab.id,
      command: { action: 'screenshot' } });
    image = reply.result?.image;
  } else if (kind === 'native' && isTauri()) {
    image = await invoke<PageImage>('provider_browser_preview', { id: tab.id });
  } else {
    if (kind === 'external') throw new Error('Page is open outside the browser');
    return captureDocument(page);
  }
  if (!image?.data) throw new Error('Page capture unavailable');
  return `data:${image.mimeType};base64,${image.data}`;
}
