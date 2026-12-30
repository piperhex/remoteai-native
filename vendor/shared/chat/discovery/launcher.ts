import type { DocumentModule } from '../../conversation/discoveryDocument';
import type { Size } from './windowBounds';

export interface Point { x: number; y: number }
export interface Launcher {
  key: string;
  editor?: DocumentModule;
  saved?: Point;
  save(point: Point): void;
}

const EDGE = 8;
const TOOL_GAP = 16;
const DESKTOP_RIGHT = 24;
const DESKTOP_BOTTOM = 64;
const SHEET_BARS = 49 + 49; // Sheet tabs and zoom bar.
const DESKTOP_SHEET_SCROLLBAR = 16;
const BOARD_TOOLS = 48 + 14; // Floating tool strip and its bottom offset.
const WIDE_MAP = 1200;
const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));

interface Area extends Size { mobile: boolean; scale: number }

// The embedded editors own their bottom controls. The note bar follows notes/reading.css.
function bottomTools({ mobile, scale }: Area, editor: Launcher['editor']) {
  if (mobile && editor === 'notes') return Math.max(40, 2.25 * 16 * scale);
  if (editor === 'boards') return BOARD_TOOLS;
  if (editor === 'workbooks') return SHEET_BARS + (mobile ? 0 : DESKTOP_SHEET_SCROLLBAR);
  return 0;
}

/** Narrow maps use several rows of tools along the bottom. Start below the header instead. */
function verticalOrigin(area: Area, editor: Launcher['editor'], maxY: number, tools: number) {
  if (editor === 'mind-map' && (area.mobile || area.width < WIDE_MAP)) {
    return { y: area.mobile ? 76 : 120, edge: 0 };
  }
  const gap = area.mobile || tools > 0 ? TOOL_GAP : DESKTOP_BOTTOM;
  return { y: maxY - gap, edge: 1 };
}

/** The host excludes system insets, navigation, the keyboard and any visible list footer. */
export function launcherBounds(area: Area, button: Size, editor?: Launcher['editor']) {
  const { width, height, mobile } = area;
  const gap = mobile ? TOOL_GAP : DESKTOP_RIGHT;
  const tools = bottomTools(area, editor);
  const maxX = Math.max(0, width - button.width);
  const maxY = Math.max(0, height - button.height - tools);
  const origin = verticalOrigin(area, editor, maxY, tools);
  const left = Math.min(EDGE, maxX / 2), top = Math.min(EDGE, maxY / 2);
  const dx = maxX - left * 2, dy = maxY - top * 2;
  // Save fractions so rotation and temporary keyboard resizes never overwrite a preferred position.
  const place = (saved?: Point) => ({
    x: left + (saved ? saved.x * dx : clamp(maxX - gap - left, dx)),
    y: top + (saved ? saved.y * dy : clamp(origin.y - top, dy)),
  });
  const fraction = (point: Point, previous?: Point) => ({
    x: dx ? clamp((point.x - left) / dx, 1) : previous?.x ?? 1,
    y: dy ? clamp((point.y - top) / dy, 1) : previous?.y ?? origin.edge,
  });
  return { place, fraction };
}
