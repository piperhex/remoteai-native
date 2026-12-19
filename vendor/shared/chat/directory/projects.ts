import type { Grouping } from '../groups/model';
import { THREAD_GROUP_PREVIEW_COUNT } from '../threadGroupPreview';
import { projectDisplayPath, projectIdentity } from '../projectPaths';

export const DIRECTORY_BYTE_BUDGET = 32 * 1024;
export const PROJECT_PREVIEW = THREAD_GROUP_PREVIEW_COUNT;
export const PROJECT_DESKTOP = { initial: 5, page: 30, parallel: 3, screens: 1 };
export const PROJECT_PHONE = { initial: 3, page: 20, parallel: 2, screens: 0.5 };

/** Keep membership keys separate from group definitions in the same journal. */
export interface ProjectEntry {
  key: string;
  kind: 'project';
  label: string;
  count: number;
  loaded: number;
  updatedAt: number;
  unread?: number;
  running?: number;
}
export interface ProjectPage { keys: string[]; limit: number }
export interface ProjectRow { id: string; cwd: string; updatedAt: number }

/** Retrying a lost reply must replay the same delta, even after another page has completed. */
export class ProjectPageHistory {
  private revisions = new Map<string, number>();
  repeated(page: ProjectPage | undefined, from: number) {
    return (page?.keys ?? ['@page']).every(key => (this.revisions.get(key) ?? -1) >= from);
  }
  record(page: ProjectPage | undefined, from: number, to: number) {
    if (to <= from) return;
    for (const key of page?.keys ?? ['@page']) this.revisions.set(key, from);
  }
}
export const projectKey = (cwd: string) => 'project:' + projectDisplayPath(cwd);
export const projectPath = (key: string) => projectDisplayPath(key.slice('project:'.length));
/** Presentation IDs can merge aliases. Paging must retain each host's original key. */
export function sectionId(key: string) {
  if (key.startsWith('project:')) return 'project:' + projectIdentity(key.slice('project:'.length));
  return key.startsWith('members:') ? 'group:' + key.slice(8) : key;
}
export function sectionKey(row: ProjectRow, grouping?: Grouping) {
  if (!grouping || !Object.hasOwn(grouping.threads, row.id)) return projectKey(row.cwd);
  const target = grouping.threads[row.id];
  return target ? 'members:' + target : 'ungrouped';
}

export function isProjectEntry(value: unknown): value is ProjectEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as ProjectEntry;
  return entry.kind === 'project' && typeof entry.key === 'string'
    && /^(project:|members:|ungrouped$|pinned$)/.test(entry.key) && typeof entry.label === 'string'
    && Number.isFinite(entry.updatedAt) && Number.isSafeInteger(entry.count) && entry.count >= 0
    && Number.isSafeInteger(entry.loaded) && entry.loaded >= 0 && entry.loaded <= entry.count
    && [entry.running, entry.unread].every(n => n === undefined
      || Number.isSafeInteger(n) && n >= 0 && n <= entry.count);
}

export function readProjectPage(value: unknown): ProjectPage {
  const page = value as ProjectPage;
  if (!page || !Array.isArray(page.keys) || !page.keys.length || page.keys.length > PROJECT_DESKTOP.initial
    || !page.keys.every(key => typeof key === 'string' && key.length > 0 && key.length <= 16_400
      && !key.includes('\0')) || new Set(page.keys).size !== page.keys.length
    || !Number.isSafeInteger(page.limit) || page.limit < 1 || page.limit > PROJECT_DESKTOP.page
    || (page.keys.length > 1 && page.limit > PROJECT_PREVIEW)) throw new Error('Invalid request');
  return { keys: page.keys, limit: page.limit };
}

export function initialPage(entries: ProjectEntry[], compact?: boolean): ProjectPage {
  return { keys: entries.filter(entry => entry.count > 0)
    .slice(0, compact ? PROJECT_PHONE.initial : PROJECT_DESKTOP.initial).map(entry => entry.key),
    limit: PROJECT_PREVIEW };
}

const encoder = new TextEncoder();
const projectBytes = (entry: unknown) => encoder.encode(JSON.stringify(entry)).byteLength + 1;

/** Reserve room for the checkpoint and page marker. Never split a row from its presentation or receipt. */
export class DirectoryBudget {
  private remaining = DIRECTORY_BYTE_BUDGET - 1024;
  take(entries: unknown[]) {
    const size = projectBytes(entries);
    if (size > this.remaining) return false;
    this.remaining -= size;
    return true;
  }

  /** Reserve the updated heading before adding any of its summaries. */
  reserve(keys: string[], get: (key: string) => ProjectEntry | undefined) {
    const result = new Set<string>();
    for (const key of keys) {
      const entry = get(key);
      if (entry && this.take([{ ...entry, loaded: entry.count }])) result.add(key);
    }
    return result;
  }
}

export interface ProjectPageMarker { key: '@page'; kind: 'page'; cursor: string | null; complete: boolean }

/** Yield for the first paint. Retry one transient interruption at the same checkpoint. */
export function continueProjectIndex(active: () => boolean, read: () => Promise<unknown>,
  failed: (error: unknown) => void) {
  const retryDelay = 750;
  const run = (retry: boolean) => {
    if (!active()) return;
    void read().catch(error => {
      if (!active()) return;
      if (retry) failed(error);
      else timeout = setTimeout(() => run(true), retryDelay);
    });
  };
  let timeout = setTimeout(() => run(false), 0);
  return () => clearTimeout(timeout);
}

/** Progress is determined by the keys already sent, so concurrent inserts and deleted anchors cannot skip a section. */
export function projectHeadings<T extends { key: string }>(entries: Iterable<T>, sent: (key: string) => boolean,
  budget: DirectoryBudget) {
  const headings: T[] = [];
  let remaining = 0;
  for (const entry of entries) {
    if (sent(entry.key)) continue;
    if (remaining || !budget.take([entry])) remaining++;
    else headings.push(entry);
  }
  const marker: ProjectPageMarker = { key: '@page', kind: 'page',
    cursor: remaining ? String(remaining) : null, complete: remaining === 0 };
  return { headings, marker };
}
