import type { ThemeColor } from '../../theme/mode';
import type { Bookmark } from './model';

const MAX_COLUMNS = 4;
const SHORTCUT_ROWS = 2;
const COLUMN_WIDTH = 82;
const tones = [
  ['#0b8065', 'accent', '#e3f5ee', 'accentSoft'],
  ['#3464ab', 'info', '#e7f0ff', 'infoSoft'],
  ['#7651ac', 'purple', '#f0eafd', 'purpleSoft'],
  ['#9b5c11', 'warning', '#fff1d9', 'warningSoft'],
  ['#b14f48', 'danger', '#fce9e6', 'dangerSoft'],
] as const;

/** Use a stable local mark so opening a new tab never contacts bookmarked sites. */
function shortcut(entry: Bookmark, color: ThemeColor) {
  let sum = 0;
  for (const character of entry.url) sum += character.charCodeAt(0);
  const [ink, inkRole, fill, fillRole] = tones[sum % tones.length];
  const [initial] = entry.title.trim();
  return { ...entry, initial: initial.toUpperCase(), color: color(ink, inkRole), background: color(fill, fillRole) };
}

/** Reserve room for the mappings below. The bookmark manager keeps the complete folder tree. */
export function homeShortcuts(entries: readonly Bookmark[], width: number, fontScale: number, color: ThemeColor) {
  const columns = Math.max(2, Math.min(MAX_COLUMNS, Math.floor(width / (COLUMN_WIDTH * Math.max(1, fontScale)))));
  const links = entries.filter(entry => entry.kind === 'link');
  const items = links.slice(0, columns * SHORTCUT_ROWS).map(link => shortcut(link, color));
  return { columns, total: links.length, items };
}
