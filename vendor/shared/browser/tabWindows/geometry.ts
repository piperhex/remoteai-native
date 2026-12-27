export interface ScreenPoint { x: number; y: number }
export interface TabHit { strip: HTMLElement; point: ScreenPoint; client: ScreenPoint; physical?: ScreenPoint; id: string }
export interface TabDrop extends TabHit {
  grab: ScreenPoint;
}
export interface TabInsertion { id: string; after: boolean }
export interface WindowDropTarget { id: string; container: HTMLElement | null }
export function findWindowDrop(windows: WindowDropTarget[], source: string, drop: TabHit,
  origins?: ReadonlyMap<string, ScreenPoint>) {
  const origin = origins?.get(source);
  const scale = drop.strip.ownerDocument.defaultView?.devicePixelRatio ?? 1;
  const physical = drop.physical ?? (origin && {
    x: origin.x + drop.client.x * scale, y: origin.y + drop.client.y * scale,
  });
  for (const { id, container } of windows) {
    const strip = container?.querySelector<HTMLElement>('.pm-browser-titlebar');
    if (!strip) continue;
    const target = origins?.get(id);
    const targetScale = strip.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    const hit = physical && target ? clientHit(strip, {
      x: (physical.x - target.x) / targetScale,
      y: (physical.y - target.y) / targetScale,
    }) : tabStripHit(strip, drop.point);
    if (hit) return { id, strip, ...hit };
  }
}
export type FindTabDrop = (drop: TabHit) => ReturnType<typeof findWindowDrop>;

// Window decorations differ between WebView2, browser popups and maximized windows. Use an actual
// pointer sample for the client origin, then follow the window if the user moves it between drags.
const offsets = new WeakMap<Window, ScreenPoint>();
export function rememberClientOrigin(view: Window, event: MouseEvent) {
  offsets.set(view, { x: event.screenX - event.clientX - view.screenX, y: event.screenY - event.clientY - view.screenY });
}

export function tabStripHit(strip: HTMLElement, point: ScreenPoint) {
  const view = strip.ownerDocument.defaultView;
  if (!view || view.closed) return;
  const frame = Math.max(0, (view.outerWidth - view.innerWidth) / 2);
  const offset = offsets.get(view) ?? { x: frame, y: Math.max(0, view.outerHeight - view.innerHeight - frame) };
  return clientHit(strip, { x: point.x - view.screenX - offset.x, y: point.y - view.screenY - offset.y });
}

function clientHit(strip: HTMLElement, { x, y }: ScreenPoint): { clientX: number; insertion?: TabInsertion } | undefined {
  const rect = strip.getBoundingClientRect();
  if (!rect.width || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return;
  const tabs = [...strip.querySelectorAll<HTMLElement>('[data-overflow-tab]')];
  const before = tabs.find(tab => { const box = tab.getBoundingClientRect(); return x < box.x + box.width / 2; });
  const id = (before ?? tabs.at(-1))?.dataset.path;
  return { clientX: x, insertion: id ? { id, after: !before } : undefined };
}
