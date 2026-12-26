import { isEditorMode } from './preferences';

function isRatio(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1;
}

function isOffset(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function selection(value: unknown) {
  if (!value || typeof value !== 'object') return;
  if (!('start' in value) || !isOffset(value.start) || !('end' in value) || !isOffset(value.end)) return;
  if (value.start > value.end || !('backwards' in value) || typeof value.backwards !== 'boolean') return;
  return { start: value.start, end: value.end, backwards: value.backwards };
}

// Only pass numeric positions to the next frame. Neither the Markdown nor a DOM range belongs in the bookmark.
function bookmark(value: unknown) {
  if (!value || typeof value !== 'object' || !('mode' in value) || !isEditorMode(value.mode)) return;
  if (!('ratio' in value) || !isRatio(value.ratio)) return;
  const preview = 'preview' in value ? value.preview : undefined;
  if (preview !== undefined && !isRatio(preview)) return;
  const selected = 'selection' in value ? selection(value.selection) : undefined;
  if ('selection' in value && value.selection !== undefined && !selected) return;
  return { mode: value.mode, ratio: value.ratio, preview, selection: selected,
    visible: 'visible' in value && value.visible === true };
}

export type EditorBookmark = NonNullable<ReturnType<typeof bookmark>>;

export function bookmarkMessage(data: object) {
  if (!('request' in data) || !isOffset(data.request)) return;
  const request = data.request;
  if ('composing' in data && data.composing === true) return { type: 'bookmark', request, composing: true } as const;
  if (!('position' in data)) return;
  const position = bookmark(data.position);
  if (position) return { type: 'bookmark', request, position } as const;
}
