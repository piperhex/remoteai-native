export const FULLSCREEN_CONTROL_SIZE = 44;
const EDGE_GAP = 12;
const MENU_GAP = 8;
const MENU_WIDTH = 220;
export type Point = { x: number; y: number };
type Insets = { top: number; bottom: number; left: number; right: number };
type Options = { saved?: Point; menuHeight: number; layout: 'menu' | 'tools' };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/** A viewer can rotate and resize for the IME. Keep its ball at the same fraction of the usable stage. */
export function floatingControls(size: { width: number; height: number }, insets: Insets, options: Options) {
  const { saved, menuHeight, layout } = options;
  const side = FULLSCREEN_CONTROL_SIZE;
  const margin = (edge: number, span: number) => layout === 'tools'
    ? Math.min(Math.max(EDGE_GAP, edge), Math.max(0, (span - side) / 2)) : Math.max(EDGE_GAP, edge);
  const left = margin(insets.left, size.width), top = margin(insets.top, size.height);
  const right = size.width - margin(insets.right, size.width);
  const bottom = size.height - margin(insets.bottom, size.height);
  const dx = Math.max(0, right - left - side), dy = Math.max(0, bottom - top - side);
  const constrain = (p: Point) => ({ x: clamp(p.x, left, left + dx), y: clamp(p.y, top, top + dy) });
  const save = (p: Point) => {
    const point = constrain(p);
    if (layout === 'menu') return point;
    return { x: dx ? (point.x - left) / dx : saved?.x ?? 1, y: dy ? (point.y - top) / dy : saved?.y ?? 0 };
  };
  const position = layout === 'tools'
    ? { x: left + (saved?.x ?? 1) * dx, y: top + (saved?.y ?? 0) * dy }
    : constrain(saved ?? { x: right - side, y: top });
  const width = Math.min(MENU_WIDTH, Math.max(0, right - left));
  const before = position.x - width - MENU_GAP;
  const after = position.x + side + MENU_GAP;
  const beside = layout === 'tools' && (before >= left || after + width <= right);
  const below = position.y + side + MENU_GAP;
  const above = position.y - menuHeight - MENU_GAP;
  const menuX = beside ? (before >= left ? before : after) : position.x + side - width;
  const menuY = beside ? position.y + (side - menuHeight) / 2 : below + menuHeight <= bottom ? below : above;
  const detailStyle = {
    ...(position.x + side / 2 > size.width / 2 ? { left } : { right: size.width - right }),
    ...(position.y + side / 2 > size.height / 2 ? { top } : { bottom: size.height - bottom }),
    maxWidth: Math.min(400, Math.max(0, right - left)),
  };
  return { position, save, detailStyle, menuStyle: { width, maxHeight: Math.max(0, bottom - top),
    left: clamp(menuX, left, right - width), top: clamp(menuY, top, bottom - menuHeight) } };
}
