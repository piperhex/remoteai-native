import type { FileHistoryRequest } from '../remote-chat/gitExtras/timeline';
import { withinPath } from './entryActions';

const hash = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(value);

function line(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10_000_000;
}

/** Construct only the two read requests allowed from the offline project browser. */
export function fileHistoryRequest(cwd: string, target: Record<string, unknown>): FileHistoryRequest | undefined {
  const { action, path, head, revision, range, skip, commit, previous, baseline, pageOffset } = target;
  if (typeof path !== 'string' || path.length > 4096 || path.includes('\0') || !withinPath(path, cwd)
    || path.split(/[\\/]/).some(part => part === '..' || part.toLowerCase() === '.git')) return;
  if (head !== undefined && !hash(head)) return;
  if (action === 'revisionFile') {
    if (!hash(commit) || (previous !== undefined && typeof previous !== 'boolean')) return;
    return { action, path, head, commit, previous };
  }
  if (action !== 'fileHistory' || typeof skip !== 'number' || !Number.isInteger(skip)
    || skip < 0 || skip > 1_000_000 || (baseline !== undefined && typeof baseline !== 'boolean')
    || (revision !== undefined && (typeof revision !== 'string' || revision.length > 256))) return;
  if (pageOffset !== undefined && (typeof pageOffset !== 'number' || !Number.isSafeInteger(pageOffset)
    || pageOffset < 0)) return;
  const request = { action: 'fileHistory' as const, path, skip, head, revision, baseline, pageOffset };
  if (range === undefined) return request;
  if (!range || typeof range !== 'object' || !('start' in range) || !('end' in range)
    || !line(range.start) || !line(range.end) || range.start > range.end) return;
  return { ...request, range: { start: range.start, end: range.end } };
}
