import type { DocumentModule } from '../../conversation/discoveryDocument';

export interface Size { width: number; height: number; editorLeft?: number }
export interface Frame extends Size { left: number; top: number }
export type Handle = 'move' | 'nw' | 'se';

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/** Leave the center topic, upper spreadsheet rows and slide title visible on a phone. */
function initialHeight(height: number, mobile: boolean, module?: DocumentModule) {
  if (!mobile) return Math.min(640, height * .78);
  if (module === 'presentations') return height * .38;
  if (module === 'mind-map' || module === 'boards' || module === 'workbooks') return height * .46;
  return Math.min(640, height * .65);
}

/** Work in the visible viewport, excluding both the keyboard and the edges used for system gestures. */
export function windowBounds(size: Size, saved?: Frame, module?: DocumentModule): Frame {
  const { width: w, height: h } = size;
  const inset = Math.min(w < 600 ? 8 : 12, Math.floor(Math.min(w, h) / 4));
  const mobile = w < 600;
  // Prefer the library column when it can fit a usable chat without hiding slide content or cells.
  const available = (size.editorLeft ?? 0) - 24 - inset;
  const beside = !mobile && available >= 360;
  const initialWidth = beside ? Math.min(440, available) : mobile ? w - 32 : 440;
  const width = clamp(saved?.width ?? initialWidth, Math.min(302, w - 2 * inset), w - 2 * inset);
  const height = clamp(saved?.height ?? initialHeight(h, mobile, module),
    Math.min(300, h - 2 * inset), h - 2 * inset);
  // The desktop canvas is centered to the right of the navigation and file list.
  const overList = beside || (!mobile && (module === 'mind-map' || module === 'boards'));
  const left = overList ? 24 : w - width - (mobile ? 16 : 24);
  return { width, height,
    left: clamp(saved?.left ?? left, inset, w - width - inset),
    top: clamp(saved?.top ?? h - height - (mobile ? 64 : 42), inset, h - height - inset) };
}

export function changeFrame(size: Size, from: Frame, handle: Handle, delta: { dx: number; dy: number }): Frame {
  const { dx, dy } = delta;
  if (handle === 'move') return windowBounds(size, { ...from, left: from.left + dx, top: from.top + dy });
  const min = windowBounds(size, { left: 0, top: 0, width: 0, height: 0 });
  const right = from.left + from.width;
  const bottom = from.top + from.height;
  if (handle === 'nw') {
    const left = clamp(from.left + dx, min.left, right - min.width);
    const top = clamp(from.top + dy, min.top, bottom - min.height);
    return { left, top, width: right - left, height: bottom - top };
  }
  return { ...from, width: clamp(from.width + dx, min.width, size.width - from.left - min.left),
    height: clamp(from.height + dy, min.height, size.height - from.top - min.top) };
}
