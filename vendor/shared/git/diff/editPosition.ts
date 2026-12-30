import type { MouseEvent } from 'react';
import { buildComparison } from './model';

export interface EditPosition {
  line: number;
  column: number;
  top?: number;
}

/** The clicked code may contain several syntax tokens and word highlights. Offsets are UTF-16 in both editors. */
function columnAt(code: HTMLElement, event: MouseEvent) {
  const { clientX: x, clientY: y } = event;
  const doc = code.ownerDocument as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  const position = doc.caretPositionFromPoint?.(x, y);
  const caret = position ? undefined : doc.caretRangeFromPoint?.(x, y);
  const node = position?.offsetNode ?? caret?.startContainer;
  const offset = position?.offset ?? caret?.startOffset;
  if (!node || offset === undefined || !code.contains(node)) return code.textContent?.length ?? 0;
  const range = doc.createRange();
  range.selectNodeContents(code);
  range.setEnd(node, offset);
  return range.toString().length;
}

export function editPosition(event: MouseEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const selection = event.currentTarget.ownerDocument.getSelection();
  if (selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return;
  if (event.target === event.currentTarget) {
    return { line: Number.MAX_SAFE_INTEGER, column: Number.MAX_SAFE_INTEGER };
  }
  const code = event.target instanceof Element && event.target.closest<HTMLElement>('.git-diff-line[data-line] > code');
  if (!code) return;
  const line = Number(code.parentElement?.dataset.line);
  if (!line) return;
  return { line, column: columnAt(code, event),
    top: code.getBoundingClientRect().top - event.currentTarget.getBoundingClientRect().top };
}

/** Reconstruct the read-only side only. The editable side always comes from the complete file on disk. */
export function originalText(path: string, patch: string, source: string) {
  const model = buildComparison(path, patch, source);
  if (!model.verified) return;
  const lines = model.blocks.flatMap(block => block.left);
  const last = lines.at(-1);
  if (!last) return '';
  const newline = last.offset < 0 ? source.endsWith('\n') : !patch.split('\n')[last.offset + 1]?.startsWith('\\');
  return lines.map(item => item.line.text).join('\n') + (newline ? '\n' : '');
}
