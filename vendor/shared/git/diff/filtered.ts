import { parseFileChange } from '../../chat/diffParser';
import type { StagingDiff } from '../../remote-chat/gitExtras/staging';
import type { ContextReader } from './context';
import { projectContext, type ComparisonSource } from './folding';

const stale = 'client.gitStaging.stalePreview';

function objectIds(text: string) {
  return /^index ([a-f0-9]+\.\.[a-f0-9]+)(?: |$)/m.exec(text)?.[1];
}

/** Recover the old side without constructing a second full-file comparison. */
export function preimage(path: string, text: string, source: ComparisonSource) {
  const file = parseFileChange({ path, kind: { type: 'update' }, diff: text }, true);
  const patch = file.lines.map((line, offset) => ({ line, offset }));
  const projection = projectContext(patch, source, 'all');
  if (!projection?.verified) throw new Error(stale);
  const before: string[] = [];
  for (const entry of projection.result) {
    if ('rows' in entry) {
      const start = entry.newStart - 1;
      for (let i = 0; i < entry.count; i++) before.push(entry.rows.after[start + i]);
    } else if (entry.line.oldLine !== undefined) before.push(entry.line.text);
  }
  return before;
}

/** The filtered patch cannot tell us where an omitted deletion was, especially after its last hunk. */
export function filteredReader(read: ContextReader, path: string, filtered: string,
  original: () => Promise<StagingDiff>): ContextReader {
  return async preview => {
    const source = await read(preview);
    if (source.text === undefined) return { ...source, filteredPreview: true };
    const patch = await original();
    if (patch.truncated) throw new Error('client.gitStaging.sourceUnavailable');
    if (objectIds(patch.text) !== objectIds(filtered)) throw new Error(stale);
    return { ...source, before: preimage(path, patch.text, source) };
  };
}
