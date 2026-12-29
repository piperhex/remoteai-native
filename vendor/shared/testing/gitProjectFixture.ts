import type { GitProjectReply, GitProjectTask } from '../remote-chat/gitExtras/project';
import type { SyncClient } from '../remote-chat/gitExtras/sync';

/** Offline UI fixture. Store only replies, never form contents or user-supplied credentials. */
export function gitProjectFixture(): SyncClient {
  const jobs = new Map<string, GitProjectReply[]>();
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
      return [...Array<GitProjectReply>(5).fill({ kind: 'running', phase: 'starting', code: 'DEMO-CODE' }), reply];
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
    return task.kind === 'clone' ? [running, running, created] : [created];
  }
  return async (cwd, request) => {
    if (request.action === 'startProject') {
      const job = String(jobs.size + 1);
      jobs.set(job, simulate(cwd, request.task));
      return { kind: 'project', reply: { kind: 'started', job } };
    }
    if (request.action === 'cancelProject') {
      return { kind: 'project', reply: { kind: 'failed', message: 'client.gitProject.cancelled' } };
    }
    if (request.action === 'projectStatus') {
      const reply = jobs.get(request.job)?.shift();
      if (reply) return { kind: 'project', reply };
    }
    throw new Error('client.gitSync.unavailable');
  };
}
