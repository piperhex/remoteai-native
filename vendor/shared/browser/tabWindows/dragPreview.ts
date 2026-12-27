import type { ScreenPoint } from './geometry';

/** Keep a tab under the pointer after it leaves the strip. Never move its live page during a drag. */
export function tabWindowDragPreview(tab: HTMLElement) {
  let preview: HTMLElement | undefined;
  return {
    show(point: ScreenPoint) {
      if (!preview) {
        preview = tab.ownerDocument.createElement('div');
        preview.className = 'pm-browser browser-dragged-tab';
        preview.setAttribute('aria-hidden', 'true');
        preview.inert = true;
        const copy = tab.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
        copy.removeAttribute('style'); copy.classList.add('active');
        preview.append(copy); tab.ownerDocument.body.append(preview);
      }
      preview.style.transform = `translate(${point.x + 12}px, ${point.y + 10}px)`;
    },
    hide() { preview?.remove(); preview = undefined; },
  };
}
