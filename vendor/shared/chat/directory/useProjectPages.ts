import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCliGui } from '../../cli-gui/context';
import { PROJECT_DESKTOP, PROJECT_PHONE, PROJECT_PREVIEW, sectionId,
  type ProjectEntry, type ProjectPage } from './projects';

interface Source {
  entries: Map<string, ProjectEntry>;
  fetch: (page: ProjectPage) => Promise<void | boolean>;
}
interface Options {
  ready: boolean;
  archived: boolean;
  projects?: ProjectEntry[];
  compact?: boolean;
  relay?: boolean;
  sending?: boolean;
  load: Source['fetch'];
}

/** A cached or older host can advertise multiple wire keys for a single Windows directory.
 * Keep each independently pageable, just like entries from distinct engines. */
function projectSources(entries: ProjectEntry[], fetch: Source['fetch']) {
  const sources: Source[] = [];
  const offsets = new Map<string, number>();
  for (const entry of entries) {
    const id = sectionId(entry.key);
    const offset = offsets.get(id) ?? 0;
    const source = sources[offset] ??= { entries: new Map<string, ProjectEntry>(), fetch };
    source.entries.set(id, entry);
    offsets.set(id, offset + 1);
  }
  return sources;
}

function combine(sources: Source[]) {
  const entries = new Map<string, ProjectEntry>();
  for (const source of sources) for (const [key, value] of source.entries) {
    const old = entries.get(key);
    if (!old) { entries.set(key, value); continue; }
    entries.set(key, { ...old, label: old.label || value.label, count: old.count + value.count,
      loaded: old.loaded + value.loaded, updatedAt: Math.max(old.updatedAt, value.updatedAt),
      running: (old.running ?? 0) + (value.running ?? 0), unread: (old.unread ?? 0) + (value.unread ?? 0) });
  }
  return entries;
}

export function previewGap(entry?: ProjectEntry) {
  return entry ? Math.max(0, Math.min(PROJECT_PREVIEW, entry.count) - entry.loaded) : 0;
}

/** Batch visible sections per engine. A slow or failed page cannot start an unbounded refill loop. */
export function useProjectPages({ ready, archived, projects, compact, relay, sending, load }: Options) {
  const cli = useCliGui();
  const cliProjects = cli?.state.archived === archived && !cli.state.search ? cli.state.projects : undefined;
  const controller = cli?.controller;
  const sources = useMemo(() => {
    const items: Source[] = [];
    function add(entries: ProjectEntry[] | undefined, fetch: Source['fetch']) {
      if (entries) items.push(...projectSources(entries, fetch));
    }
    add(projects, load);
    if (controller) for (const engine of ['claude', 'gemini'] as const) {
      add(cliProjects?.[engine], page => controller.loadProjects(engine, page));
    }
    return items;
  }, [projects, load, cliProjects, controller]);
  const entries = useMemo(() => combine(sources), [sources]);
  const policy = compact ? PROJECT_PHONE : PROJECT_DESKTOP;
  const queue = useMemo(() => ({
    busy: new Set<string>(), manual: new Set<string>(), failed: new Set<string>(),
    attempts: new Map<string, string>(), serial: Promise.resolve(), slow: false,
  }), [ready, archived, load, controller]);
  const [version, update] = useState(0);
  const busy = useMemo(() => new Set(queue.busy), [queue, version]);
  // A replacement snapshot can evict a previously complete preview without changing the connection.
  useEffect(() => {
    for (const key of queue.attempts.keys()) {
      if (sources.some(source => previewGap(source.entries.get(key)))) continue;
      queue.attempts.delete(key);
      queue.failed.delete(key);
    }
  }, [queue, sources]);
  const current = useRef(queue);
  current.current = queue;
  const constrained = relay || sending || queue.slow;
  const request = useCallback((keys: string[], more = false, retry = false) => {
    if (!ready) return Promise.resolve();
    const batch = keys.filter(key => {
      if (more) return !queue.manual.has(key);
      return !queue.busy.has(key) && (retry || !queue.failed.has(key))
        && sources.some(source => previewGap(source.entries.get(key)));
    }).slice(0, constrained ? 2 : policy.initial);
    if (!batch.length) return Promise.resolve();
    // The byte budget can end a batch in the middle of a project. Progress on any key rearms the rest.
    const signature = JSON.stringify(batch.map(key => [key, ...sources.map(source => {
      const entry = source.entries.get(key);
      return entry && [entry.loaded, entry.count];
    })]));
    if (!more && !retry && batch.every(key => queue.attempts.get(key) === signature)) return Promise.resolve();
    for (const key of batch) {
      if (more) queue.manual.add(key);
      queue.busy.add(key);
      queue.failed.delete(key);
      queue.attempts.set(key, signature);
    }
    update(value => value + 1);
    const run = async () => {
      if (current.current !== queue) return;
      const start = Date.now();
      const failed = await fetchPages({ sources, batch, more, policy, constrained });
      queue.slow = Date.now() - start >= SLOW_PAGE_MS || failed.size > 0;
      for (const key of batch) {
        if (more) queue.manual.delete(key);
        if (!queue.manual.has(key)) queue.busy.delete(key);
        if (failed.has(key)) queue.failed.add(key);
        else queue.failed.delete(key);
      }
      if (current.current === queue) update(value => value + 1);
    };
    queue.serial = queue.serial.then(run);
    return queue.serial;
  }, [ready, sources, queue, policy, constrained]);
  const preview = useCallback((keys: string[]) => {
    if (!busy.size && !queue.busy.size) void request(keys);
  }, [busy, queue, request]);
  const canPage = (key: string) => {
    const entry = entries.get(key);
    return !!entry && entry.loaded < entry.count;
  };
  const expand = (key: string) => {
    if (canPage(key) && entries.get(key)!.loaded <= PROJECT_PREVIEW) void request([key], true);
  };
  return { entries, busy, preview, canPage, expand, enabled: ready && entries.size > 0,
    screens: constrained ? policy.screens / 2 : policy.screens,
    failed: queue.failed, retry: (key: string) => request([key], false, true),
    more: (key: string) => request([key], true) };
}

const SLOW_PAGE_MS = 1200;
async function fetchPages({ sources, batch, more, policy, constrained }: {
  sources: Source[]; batch: string[]; more: boolean; policy: typeof PROJECT_DESKTOP; constrained: boolean;
}) {
  const tasks = sources.map(source => ({ source, keys: batch.filter(key => {
    const entry = source.entries.get(key);
    return entry && (more ? entry.loaded < entry.count : previewGap(entry));
  }) })).filter(task => task.keys.length);
  // The wire protocol reserves the preview size for "fill to five", even when five rows are already loaded.
  const share = Math.max(1, Math.floor(policy.page / Math.max(1, tasks.length)));
  const limit = more ? (share === PROJECT_PREVIEW ? share - 1 : share) : PROJECT_PREVIEW;
  const parallel = constrained ? 1 : policy.parallel;
  const failed = new Set<string>();
  for (let i = 0; i < tasks.length; i += parallel) {
    await Promise.all(tasks.slice(i, i + parallel).map(async task => {
      const keys = task.keys.map(key => task.source.entries.get(key)!.key);
      try {
        if (await task.source.fetch({ keys, limit }) !== false) return;
      } catch { /* The host may disconnect before the controller has settled the request. */ }
      for (const key of task.keys) failed.add(key);
    }));
  }
  return failed;
}
export type ProjectPages = ReturnType<typeof useProjectPages>;
