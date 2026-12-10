// Some newsletters contain nested tables whose minimum content width exceeds the reader even after reflow.
// WebView zoom includes the scaled height in layout, so the footer stays immediately after the message.
export function fitMailTemplate(reader: HTMLElement) {
  const template = reader.querySelector<HTMLElement>('.mail-template');
  if (!template) return;
  let viewport = 0;
  function fit() {
    if (!template || !reader.clientWidth) return;
    viewport = reader.clientWidth;
    template.style.removeProperty('zoom');
    template.style.removeProperty('width');
    const available = template.clientWidth;
    if (!available || template.scrollWidth <= available + 1) return;
    const authoredWidth = Array.from(template.querySelectorAll('table[width]')).reduce((largest, table) => {
      const width = table.getAttribute('width') ?? '';
      return /^\d{1,4}$/.test(width) ? Math.max(largest, Number(width)) : largest;
    }, 0);
    const width = Math.max(template.scrollWidth, authoredWidth);
    template.style.width = width + 'px';
    template.style.setProperty('zoom', String(available / Math.max(width, template.scrollWidth)));
  }
  fit();
  const observer = typeof ResizeObserver === 'undefined' ? undefined :
    new ResizeObserver(() => { if (viewport !== reader.clientWidth) fit(); });
  observer?.observe(reader);
  reader.addEventListener('load', fit, true);
  return () => {
    observer?.disconnect();
    reader.removeEventListener('load', fit, true);
  };
}
