import type { DownloadSnapshot } from './backend';
import type { DownloadTask } from './types';

export function restoredDownload(task: DownloadTask, active: boolean): DownloadTask {
  if (active || task.browser) return task;
  const interrupted = ['queued', 'preparing', 'downloading', 'verifying'].includes(task.status);
  return { ...task, bytesPerSecond: undefined,
    status: interrupted ? 'paused' : task.status === 'saving' ? 'ready' : task.status };
}

/** A response started before a local write must never erase that write or resurrect a removed row. */
export function reconcileDownloads(options: {
  current: DownloadTask[]; before: Map<string, DownloadTask>;
  snapshot: DownloadSnapshot; protectedIds: Set<string>;
}): DownloadTask[] {
  const { current, before, snapshot, protectedIds } = options;
  const latest = new Map(current.map(task => [task.id, task]));
  const active = new Set(snapshot.activeIds);
  const tasks = snapshot.tasks.flatMap(task => {
    const local = latest.get(task.id);
    if (!local && before.has(task.id)) return [];
    if (local && (protectedIds.has(task.id) || before.get(task.id) !== local)) return [local];
    return [restoredDownload(task, active.has(task.id))];
  });
  const ids = new Set(tasks.map(task => task.id));
  for (const task of current) {
    if (!ids.has(task.id) && (protectedIds.has(task.id) || before.get(task.id) !== task)) tasks.push(task);
  }
  return tasks.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}
