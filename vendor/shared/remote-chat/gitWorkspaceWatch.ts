import type { GitChanges, GitHistory, GitRepository, GitRepositoryEntry } from './gitTypes';
import type { GitWorkspaceState } from './gitWorkspaceModel';
import type { WatchGuiTool } from './toolUpdates';

interface WorkspaceViews {
  entries: () => Promise<GitRepositoryEntry[]>;
  changes: (list: GitRepositoryEntry[], states: GitWorkspaceState[]) => GitChanges;
  repository: (list: GitRepositoryEntry[], repositories: GitRepository[]) => GitRepository;
  history: (entry: GitRepositoryEntry, page: GitHistory) => GitHistory;
}

/** Project-relative paths and submodule totals must be identical for snapshots and manual reads. */
export function workspaceWatch(watch: WatchGuiTool, views: WorkspaceViews): WatchGuiTool {
  return <T>(body: Record<string, unknown>, receive: (value: T) => void, unavailable: () => void) => {
    const { operation } = body;
    if (operation !== 'guiGitRepository' && operation !== 'guiGitChanges' && operation !== 'guiGitHistory') {
      return watch(body, receive, unavailable);
    }
    let stopped = false;
    const stops: Array<() => void> = [];
    const close = () => { stopped = true; stops.splice(0).forEach(stop => stop()); };
    const fallback = () => { if (!stopped) { close(); unavailable(); } };
    void views.entries().then(list => {
      if (stopped) return;
      const available = list.filter(entry => entry.available);
      if (!available.length) return fallback();
      if (operation === 'guiGitHistory') {
        const entry = available.find(item => item.root === body.cwd) ?? available[0];
        const stop = watch<GitHistory>({ ...body, cwd: entry.root }, page => {
          if (!stopped) receive(views.history(entry, page) as T);
        }, fallback);
        if (stopped) stop(); else stops.push(stop);
        return;
      }
      const values = new Map<string, GitRepository | GitChanges>();
      for (const entry of available) {
        const stop = watch<GitRepository | GitChanges>({ operation, cwd: entry.root }, value => {
          if (stopped) return;
          values.set(entry.root, value);
          if (values.size !== available.length) return;
          if (operation === 'guiGitChanges') {
            const states = available.map(item => ({ entry: item, changes: values.get(item.root) as GitChanges }));
            receive(views.changes(list, states) as T);
          } else {
            receive(views.repository(list, available.map(item => values.get(item.root) as GitRepository)) as T);
          }
        }, fallback);
        if (stopped) { stop(); break; }
        stops.push(stop);
      }
    }).catch(fallback);
    return close;
  };
}
