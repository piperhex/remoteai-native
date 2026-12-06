import type { Turn } from '../conversation/types';
import type { DiffFile } from './diff';
import { parseFileChange } from './diffParser';

const EMPTY: readonly DiffFile[] = [];

function changedLines(file: DiffFile) {
  return file.lines.filter(line => line.kind === 'add' || line.kind === 'remove');
}

export function reviewPathKey(cwd = '') {
  const windows = /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(cwd);
  const normalize = (path: string) => windows ? path.replace(/\\/g, '/')
    .replace(/^\/\/\?\/UNC\//i, '//').replace(/^\/\/\?\//, '').toLowerCase() : path;
  const root = normalize(cwd);
  const prefix = root.endsWith('/') ? root : root + '/';
  return (path: string) => {
    const key = normalize(path);
    return root && key.startsWith(prefix) ? key.slice(prefix.length) : key;
  };
}

// Observed paths are combined for display. Restore operations use the recorded edits.
export function mergeReviewFiles(recorded: readonly DiffFile[], observation?: Turn['workspaceObservation'], cwd?: string) {
  if (!observation?.paths.length) return { summary: recorded, observed: EMPTY };
  const key = reviewPathKey(cwd);
  const known = new Map<string, string>();
  const groups = new Map<string, DiffFile[]>();
  for (const file of recorded) {
    const id = key(file.path);
    known.set(id, id);
    if (file.previousPath) known.set(key(file.previousPath), id);
    const group = groups.get(id);
    if (group) group.push(file);
    else groups.set(id, [file]);
  }
  const previews = new Map(observation.previews?.map(file => [file.path, file]));
  const observed: DiffFile[] = [];
  const replaced = new Set<string>();
  for (const path of observation.paths) {
    const id = known.get(key(path));
    const preview = previews.get(path);
    // Git reports the two sides of a rename separately. Keep the recorded move and its metadata.
    if (id !== undefined && (!preview?.diff || groups.get(id)?.some(file => file.previousPath))) continue;
    const file = parseFileChange({ path, kind: { type: preview?.kind ?? 'update' }, diff: preview?.diff ?? '' }, true);
    if (id !== undefined) {
      const actual = changedLines(file);
      const attributed = groups.get(id)!.flatMap(changedLines);
      if (actual.length === attributed.length && actual.every((line, index) => {
        const previous = attributed[index];
        return line.kind === previous.kind && line.text === previous.text
          && line.oldLine === previous.oldLine && line.newLine === previous.newLine;
      })) continue;
      replaced.add(id);
    }
    observed.push(file);
  }
  const summary = observed.length ? [...recorded.filter(file => !replaced.has(key(file.path))), ...observed] : recorded;
  return { summary, observed };
}
