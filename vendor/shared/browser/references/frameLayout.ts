// An iframe in a display:none tab has a document, but Chromium returns empty rectangles for all its elements.
const parked = new WeakMap<HTMLElement, { count: number; display: string; priority: string }>();

export async function withFrameLayout<T>(frame: HTMLIFrameElement, run: () => Promise<T>): Promise<T> {
  const outer = frame.ownerDocument.defaultView;
  const inner = frame.contentWindow;
  if (!outer || !inner || !frame.isConnected) throw new Error('market.browserTabUnavailable');
  const owners: HTMLElement[] = [];
  const width = inner.innerWidth || outer.innerWidth;
  const height = inner.innerHeight || outer.innerHeight;
  for (let node = frame.parentElement; node; node = node.parentElement) {
    const prior = parked.get(node);
    if (!prior && outer.getComputedStyle(node).display !== 'none') continue;
    owners.push(node);
    if (prior) { prior.count++; continue; }
    parked.set(node, { count: 1, display: node.style.display, priority: node.style.getPropertyPriority('display') });
    node.style.setProperty('display', 'flex', 'important');
    node.style.setProperty('--browser-reference-width', width + 'px');
    node.style.setProperty('--browser-reference-height', height + 'px');
    node.setAttribute('data-browser-reference-layout', '');
  }
  // Flush the host document's layout before reading geometry from its nested browsing context.
  if (owners.length) frame.getBoundingClientRect();
  try { return await run(); }
  finally {
    for (const node of owners) {
      const saved = parked.get(node);
      if (!saved || --saved.count) continue;
      parked.delete(node);
      node.style.setProperty('display', saved.display, saved.priority);
      node.removeAttribute('data-browser-reference-layout');
      node.style.removeProperty('--browser-reference-width');
      node.style.removeProperty('--browser-reference-height');
    }
  }
}
