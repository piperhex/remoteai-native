import type { GitProjectReply, GitProjectTask } from '../remote-chat/gitExtras/project';
import type { SyncClient } from '../remote-chat/gitExtras/sync';
import { projectStatusWatch } from '../remote-chat/gitExtras/protocol';
import { withGuiToolWatch, type WatchGuiTool } from '../remote-chat/toolUpdates';

/** Offline UI fixture. Store only replies, never form contents or user-supplied credentials. */
export function gitProjectFixture(created?: () => void): SyncClient {
  const jobs = new Map<string, GitProjectReply[]>();
  let sequence = 0;
  const verified: GitProjectReply = { kind: 'verified' };
  const running = { kind: 'running', phase: 'receiving', percent: 42 } as const;
  const failed = { kind: 'failed', message: 'client.gitProject.authFailed' } as const;
  function simulate(cwd: string, task: GitProjectTask): GitProjectReply[] {
    if (task.kind === 'login' || task.kind === 'more' || task.kind === 'githubDevice') {
      if (task.kind === 'login' && task.token === 'denied') return [failed];
      const more = task.kind === 'more';
      const items = Array.from({ length: more ? 2 : 12 }, (_, index) => {
        const name = 'studio/' + (['atlas', 'dashboard', 'docs'][index] || 'package-' + (index + 1));
        const path = more ? name + '-android' : name;
        return { name: path, url: 'https://github.com/' + path + '.git', private: index % 2 === 0 };
      });
      const reply = { kind: 'repositories', session: 'test', username: 'developer', items, more: !more } as const;
      if (task.kind !== 'githubDevice') return [reply];
      return [{ kind: 'running', phase: 'starting', code: 'DEMO-CODE' }, reply];
    }
    if (task.kind === 'test' || task.kind === 'clone') {
      const { url, identity, fingerprint } = task.connection;
      if (url.includes('private') && identity.method === 'system') return [failed];
      if (identity.method === 'https' && identity.secret === 'denied') return [failed];
      if (!url.startsWith('https://') && !fingerprint) {
        return [{ kind: 'trust', fingerprint: 'SHA256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }];
      }
    }
    if (task.kind !== 'clone' && task.kind !== 'init') return [verified];
    if (cwd.endsWith('/Work')) return [{ kind: 'failed', message: 'client.gitProject.notEmpty' }];
    const created = { kind: 'created', cwd, saveFailed: false } as const;
    return task.kind === 'clone' ? [running, created] : [created];
  }
  const watch: WatchGuiTool = <T>(input: Record<string, unknown>, receive: (value: T) => void, unavailable: () => void) => {
    const job = projectStatusWatch(input)?.request.job;
    const replies = job && jobs.get(job);
    if (!job || !replies) { unavailable(); return () => {}; }
    const push = (reply: GitProjectReply) => {
      if (!jobs.has(job)) return;
      if (reply.kind === 'created') created?.();
      receive({ kind: 'project', reply } as T);
    };
    const [initial, result] = replies;
    push(initial);
    const timer = result && setTimeout(() => push(result), initial.kind === 'running' && initial.code ? 5000 : 1300);
    return () => { clearTimeout(timer); jobs.delete(job); };
  };
  return withGuiToolWatch<SyncClient>(async (cwd, request) => {
    if (request.action === 'startProject') {
      const job = '00000000-0000-4000-8000-' + String(++sequence).padStart(12, '0');
      jobs.set(job, simulate(cwd, request.task));
      return { kind: 'project', reply: { kind: 'started', job } };
    }
    if (request.action === 'cancelProject') {
      jobs.delete(request.job);
      return { kind: 'project', reply: { kind: 'failed', message: 'client.gitProject.cancelled' } };
    }
    throw new Error('client.gitSync.unavailable');
  }, watch);
}
