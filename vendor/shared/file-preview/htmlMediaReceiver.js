// External classic script: installed before page scripts under the desktop's strict content policy.
(() => {
  const channel = document.currentScript?.dataset.channel;
  // Native delivers updates into a top-level page without exposing a message bridge to the document.
  const framed = parent !== window;
  const media = new Set();
  const updates = new Set();
  let failed = false;
  let documentLoaded = false;
  let resourcesLoaded = false;
  let notified = false;

  function notifyLoaded() {
    if (!documentLoaded || !resourcesLoaded || notified) return;
    notified = true;
    window.removeEventListener('load', deferLoad, true);
    // Retain one window load notification, after deferred images have usable dimensions.
    queueMicrotask(() => window.dispatchEvent(new Event('load')));
  }

  function deferLoad(event) {
    if (event.target !== document && event.target !== window) return;
    event.stopImmediatePropagation();
    documentLoaded = true;
    notifyLoaded();
  }

  async function complete() {
    await Promise.all([...updates]);
    for (const element of media) {
      if (!element.currentSrc) element.load();
    }
    resourcesLoaded = true;
    notifyLoaded();
    if (framed) parent.postMessage({ channel, type: 'loaded', failed }, '*');
  }

  async function update({ id, attribute, value }) {
    if (!['src', 'poster', 'srcset', 'css'].includes(attribute) || typeof id !== 'string'
      || !/^\d+$/.test(id) || typeof value !== 'string') return;
    if (attribute === 'css') {
      document.documentElement.style.setProperty(`--preview-${channel}-${id}`, `url(${JSON.stringify(value)})`);
      const image = new Image(); image.src = value;
      await image.decode().catch(() => { failed = true; });
      return;
    }
    const marker = `data-preview-${attribute}`;
    for (const element of document.querySelectorAll(`[${marker}="${id}"]`)) {
      if (element instanceof HTMLImageElement) {
        const image = new Image();
        if (attribute === 'srcset') {
          image.sizes = element.getAttribute('sizes') ?? ''; image.srcset = value;
        } else image.src = value;
        // Keep the valid loading image visible until decoding finishes, including slow HTTP images.
        await image.decode().catch(() => { failed = true; });
      }
      // Preserve selections made by page scripts while the initial resource was still loading.
      const placeholder = element.getAttribute('data-preview-placeholder');
      if (!element.hasAttribute(attribute) || attribute === 'src' && element.getAttribute('src') === placeholder) {
        element.setAttribute(attribute, value);
      }
      element.removeAttribute(marker);
      if (element instanceof HTMLImageElement) {
        // Settle this image once. Decoding a large gallery again at completion can exhaust a phone's memory.
        await element.decode().catch(() => undefined);
        element.removeAttribute('aria-busy');
        element.removeAttribute('data-preview-placeholder');
      }
      if (element.tagName !== 'SOURCE') continue;
      const parentImage = element.parentElement?.querySelector('img');
      if (parentImage) await parentImage.decode().catch(() => undefined);
      if (element.parentElement instanceof HTMLMediaElement) {
        // Select once after all alternatives arrive, without restarting an already playing video.
        media.add(element.parentElement);
      }
    }
  }

  window.addEventListener('load', deferLoad, true);
  if (framed) document.addEventListener('click', event => {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const anchor = event.target.closest('a[data-preview-image-link]');
    if (!anchor || anchor.href !== anchor.dataset.previewImageLink) return;
    event.preventDefault();
    parent.postMessage({ channel, type: 'image', url: anchor.href }, '*');
  });
  window.addEventListener('message', event => {
    if (!channel || event.source !== parent || event.data?.channel !== channel) return;
    if (event.data.type === 'complete') void complete();
    else {
      const pending = update(event.data);
      updates.add(pending);
      void pending.finally(() => updates.delete(pending));
    }
  });
  if (framed) document.addEventListener('DOMContentLoaded', () => parent.postMessage({ channel, type: 'ready' }, '*'),
    { once: true });
})();
