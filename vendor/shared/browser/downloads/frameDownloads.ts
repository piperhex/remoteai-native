type FrameAction = (url: URL, name: string) => void;

function pdfName(anchor: HTMLAnchorElement, url: URL) {
  let name = anchor.download;
  if (!name && /^https?:$/.test(url.protocol)) {
    try { name = decodeURIComponent(url.pathname.split('/').at(-1) ?? ''); } catch { return; }
  }
  if (/\.pdf$/i.test(name) || /\.pdf$/i.test(url.pathname) || /^data:application\/pdf[;,]/i.test(url.href)
    || anchor.type.toLowerCase() === 'application/pdf') return name;
}

/** Cross-origin documents remain under the host browser's download controls. */
export function observeFrameDownloads(frame: HTMLIFrameElement | null, actions: {
  enqueue?: FrameAction; previewPdf?: FrameAction; active: () => boolean;
}) {
  const page = frame?.contentDocument;
  if (!page) return;
  const click = (event: MouseEvent) => {
    if (!actions.active() || event.defaultPrevented || event.button !== 0
      || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) {
      return;
    }
    const anchor = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]');
    if (!anchor?.href) return;
    let url: URL;
    try { url = new URL(anchor.href); } catch { return; }
    const fromPage = url.protocol === 'data:' || url.origin === window.location.origin;
    if (!fromPage || !/^(?:https?|blob|data):$/.test(url.protocol) || url.username || url.password) return;
    const pdf = pdfName(anchor, url);
    if (pdf !== undefined && actions.previewPdf) {
      event.preventDefault();
      actions.previewPdf(url, pdf);
    } else if (anchor.hasAttribute('download') && actions.enqueue) {
      event.preventDefault();
      actions.enqueue(url, anchor.download);
    }
  };
  page.addEventListener('click', click);
  const prototype: HTMLAnchorElement = Object.getPrototypeOf(page.createElement('a'));
  const original = prototype.click;
  const observeDetached = function (this: HTMLAnchorElement) {
    if (this.isConnected) return original.call(this);
    this.addEventListener('click', click);
    try { original.call(this); }
    finally { this.removeEventListener('click', click); }
  };
  prototype.click = observeDetached;
  return () => {
    page.removeEventListener('click', click);
    if (prototype.click === observeDetached) prototype.click = original;
  };
}
