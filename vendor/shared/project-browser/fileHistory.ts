import { createContext } from 'react';
import { EditorState } from '@codemirror/state';
import { Chunk } from '@codemirror/merge';
import { originalBlameLine } from './blameGutter';
import type { FileLineRange, TimelineClient } from '../remote-chat/gitExtras/timeline';

export interface FileTimelineTarget {
  path: string;
  commit?: string;
  range?: FileLineRange;
  revision?: string;
  pageOffset?: number;
  invalidLines?: boolean;
}
export interface FileTimeline {
  client: TimelineClient;
  cwd: string;
  open: (target: FileTimelineTarget) => void;
}
export const FileTimelineContext = createContext<FileTimeline | undefined>(undefined);

/** Convert a draft selection to saved line numbers, refusing selections that cross an edit. */
export function savedRange(state: EditorState, savedText: string): FileLineRange | undefined {
  const { from, to } = state.selection.main;
  const first = state.doc.lineAt(from);
  const last = state.doc.lineAt(Math.max(from, to - 1));
  const saved = EditorState.create({ doc: savedText }).doc;
  if (state.doc.eq(saved)) return { start: first.number, end: last.number };
  const chunks = Chunk.build(saved, state.doc, { scanLimit: 500, timeout: 50 });
  if (chunks.some(item => item.fromB <= last.to && item.toB > first.from)) return;
  const start = originalBlameLine(saved, chunks, first.from);
  const end = originalBlameLine(saved, chunks, last.from);
  if (start === null || end === null || end - start !== last.number - first.number) return;
  return { start, end };
}
