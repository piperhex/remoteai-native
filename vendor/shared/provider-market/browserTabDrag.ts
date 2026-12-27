import { browserTabDragLayout } from './browserTabDragLayout';
import { scrollDraggedTabs } from './browserTabDragScroll';
import type { FindTabDrop, TabDrop } from '../browser/tabWindows/geometry';
import { tabWindowDragPreview } from '../browser/tabWindows/dragPreview';

export type ReorderBrowserTab = (id: string, targetId: string, after: boolean) => void;
export interface BrowserTabDragActions {
  reorder: ReorderBrowserTab; select: (id: string) => void;
  dropOutside?: (drop: TabDrop) => void;
  float?: (drop: TabDrop, event: PointerEvent) => boolean;
  findDrop?: FindTabDrop;
}

const DETACH_MARGIN = 8;

/** Share one captured pointer with bookmark drops; only horizontal movement engages tab sorting. */
export function createBrowserTabDrag(element: HTMLElement, actions: BrowserTabDragActions, start: {
  x: number; y: number;
}) {
  const strip = element.closest<HTMLElement>('[role=tablist]');
  const source = element.closest<HTMLElement>('[data-overflow-tab]');
  if (!strip || !source?.dataset.path) return;
  const id = source.dataset.path;
  const titlebar = strip.closest<HTMLElement>('.pm-browser-titlebar') ?? strip;
  const grab = {
    x: start.x - source.getBoundingClientRect().left + parseFloat(getComputedStyle(titlebar).paddingLeft),
    y: start.y - titlebar.getBoundingClientRect().top,
  };
  const layout = browserTabDragLayout(strip, source);
  const preview = actions.dropOutside && tabWindowDragPreview(source);
  const initialScroll = strip.scrollLeft;
  let point = start, frame = 0, previousTime = 0;
  let sorting = false, ended = false, inside = false;
  let outside = false;
  let marker: HTMLElement | null = null;
  let destination: { id: string; after: boolean } | undefined;
  const render = () => {
    const bounds = strip.getBoundingClientRect();
    inside = !outside && point.y >= bounds.top && point.y <= bounds.bottom;
    const delta = point.x - start.x + strip.scrollLeft - initialScroll;
    destination = layout.preview(inside ? delta : 0);
  };
  const scroll = (time: number) => {
    if (ended) return;
    if (previousTime && inside) {
      const before = strip.scrollLeft;
      scrollDraggedTabs(strip, point.x, time - previousTime);
      if (before !== strip.scrollLeft) render();
    }
    previousTime = time;
    frame = requestAnimationFrame(scroll);
  };
  return {
    update(event: PointerEvent, keepBookmarkTarget = false) {
      if (ended) return;
      const { clientX: x, clientY: y } = event;
      point = { x, y };
      const bar = titlebar.getBoundingClientRect();
      const view = strip.ownerDocument.defaultView;
      const beyondWindow = view && (x < 0 || x >= view.innerWidth || y < 0 || y >= view.innerHeight);
      const scrollAtEdge = strip.scrollWidth > strip.clientWidth && !beyondWindow;
      const horizontal = scrollAtEdge ? 0 : Math.max(bar.left - x, x - bar.right);
      outside = !!preview && (!!beyondWindow || Math.max(bar.top - y, y - bar.bottom, horizontal) > DETACH_MARGIN);
      marker?.removeAttribute('data-tab-insert'); marker = null;
      if (outside) {
        if (actions.float && !keepBookmarkTarget && event.type === 'pointermove' && event.pointerType === 'mouse'
          && actions.float({ id, strip, grab, client: point, point: { x: event.screenX, y: event.screenY } }, event)) {
          return true;
        }
        preview?.show(point);
        const hit = actions.findDrop?.({ id, strip, client: point, point: { x: event.screenX, y: event.screenY } });
        if (hit?.insertion) {
          marker = hit.strip.querySelector<HTMLElement>(`[data-path="${CSS.escape(hit.insertion.id)}"]`);
          if (marker) marker.dataset.tabInsert = hit.insertion.after ? 'after' : 'before';
        }
      }
      else preview?.hide();
      if (!sorting && Math.abs(x - start.x) <= Math.abs(y - start.y)) return;
      if (!sorting) {
        sorting = true; actions.select(id);
        source.dataset.tabDragging = 'true'; strip.dataset.tabDragging = 'true';
      }
      render();
      if (!frame) frame = requestAnimationFrame(scroll);
    },
    finish(commit: boolean, event?: PointerEvent) {
      if (ended) return;
      ended = true; cancelAnimationFrame(frame);
      preview?.hide();
      marker?.removeAttribute('data-tab-insert');
      const target = commit && inside && source.isConnected ? destination : undefined;
      source.removeAttribute('data-tab-dragging'); strip.removeAttribute('data-tab-dragging');
      layout.finish(target);
      if (target) actions.reorder(id, target.id, target.after);
      if (commit && event && outside && source.isConnected) {
        actions.dropOutside?.({ id, strip, grab, client: { x: event.clientX, y: event.clientY },
          point: { x: event.screenX, y: event.screenY } });
      }
    },
  };
}
