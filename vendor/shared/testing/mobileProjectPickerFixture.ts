import { ChatController } from '../remote-chat/client/controller';
import { GIT_WORKFLOW } from '../remote-chat/gitExtras/protocol';
import type { SyncRequest } from '../remote-chat/gitExtras/sync';
import { gitProjectFixture } from './gitProjectFixture';
import { getGuiToolWatch, withGuiToolWatch } from '../remote-chat/toolUpdates';
import type { ProjectDirectory } from '../remote-chat/projectDirectories';
import type { GitRequest, GitStatus } from '../remote-chat/gitWorkspace';

const longProject = '仓储管理系统-移动客户端-长项目名称单行显示验证';
const longBranch = 'feature/warehouse-mobile-client-with-a-very-long-branch-name';

function fixtureGit(cwd: string) {
  const checkout = (branch: string) => ({ branch, tracking: new Set<string>(), fetched: false });
  const repos = new Map([[cwd, checkout('main')], [`${cwd}/${longProject}`, checkout(longBranch)]]);
  return (input: GitRequest): GitStatus => {
    const repo = repos.get(input.cwd);
    if (!repo) throw new Error('not a repository');
    const { tracking } = repo;
    const names = ['main', longBranch, 'release', 'worktree'];
    if (input.cwd !== cwd) names.push(...Array.from({ length: 20 }, (_, index) => `topic/change-${index + 1}`));
    if (input.operation === 'switch') {
      if (input.create || (!names.includes(input.branch) && !tracking.has(input.branch))
        || input.branch === 'worktree') throw new Error('checkout');
      repo.branch = input.branch;
    }
    if (input.operation === 'fetch') repo.fetched = true;
    const remotes = ['feature/search', ...(repo.fetched ? ['fix/layout'] : [])];
    if (input.operation === 'switchRemote') {
      if (!remotes.includes(input.localBranch) || input.reference !== 'refs/remotes/origin/' + input.localBranch) {
        throw new Error('checkout');
      }
      tracking.add(input.localBranch);
      repo.branch = input.localBranch;
    }
    names.push(...tracking);
    const expanded = input.operation === 'fetch' || (input.operation === 'status' && input.includeRemoteBranches);
    return { cwd: input.cwd, branch: repo.branch, changedFiles: 0, isWorktree: false,
      branches: names.map(name => ({ name, occupied: name === 'worktree' })),
      remoteBranches: expanded ? remotes.map(localBranch => ({ name: 'origin/' + localBranch, localBranch,
        reference: 'refs/remotes/origin/' + localBranch, create: !tracking.has(localBranch), occupied: false }))
        : undefined };
  };
}

/** Deterministic host responses shared by Native and mobile Web UI checks. */
export function createMobileProjectPickerFixture(extraProjects = 0) {
  const cwd = 'E:/Workspace';
  const projects = [{ cwd, label: 'Workspace' }, { cwd: `${cwd}/Projects`, label: 'Projects' }];
  projects.push({ cwd: `${cwd}/${longProject}`, label: longProject });
  const git = fixtureGit(cwd);
  const sync = gitProjectFixture();
  for (let index = 1; index <= extraProjects; index++) {
    projects.push({ cwd: `${cwd}/studio-${index}`, label: `studio-${index}` });
  }
  const shortcuts = { home: 'C:/Users/RemoteUser', desktop: 'D:/Cloud/Desktop', downloads: 'D:/Downloads',
    documents: 'D:/Cloud/Documents' };
  const entries = new Map<string, ProjectDirectory[]>([
    ['', [{ name: 'E:', path: 'E:/' }]], ['E:/', [{ name: 'Workspace', path: cwd }]],
    [cwd, ['Apps', 'Design', 'Projects', 'RemoteAI', 'Work', 'Temp'].map((name, index) => ({
      name, path: `${cwd}/${name}`, directory: true, modified: 1793268120 - index * 86400,
    }))], ...Object.values(shortcuts).map(path => [path, []] as [string, ProjectDirectory[]]),
  ]);
  for (const entry of entries.get(cwd)!) entries.set(entry.path, []);
  const fixture = { calls: [] as object[], failRead: false, failCreate: false, failCheckout: false };
  const request = async <T,>(_method: string, body?: unknown): Promise<T> => {
    const input = body as { operation: string; directory: string; path: string; name: string; cwd: string;
      request: GitRequest };
    if (input.operation === GIT_WORKFLOW) {
      const { cwd, request } = body as { cwd: string; request: SyncRequest };
      return await sync(cwd, request) as T;
    }
    fixture.calls.push(input);
    if (input.operation === 'guiGitWorkspace') {
      if ((input.request.operation === 'switch' || input.request.operation === 'switchRemote') && fixture.failCheckout) {
        fixture.failCheckout = false;
        throw new Error('client.git.cannotSwitchBranchesCheckLocalChangesAndWhetherAnotherWorktree');
      }
      return git(input.request) as T;
    }
    if (input.operation === 'guiProjects') return projects as T;
    if (input.operation === 'guiProjectSelect') return { cwd: input.cwd, label: input.cwd.split('/').at(-1) } as T;
    if (input.operation === 'projectEntryAction') {
      if (fixture.failCreate) { fixture.failCreate = false; throw new Error('failed'); }
      const path = `${input.path}/${input.name}`;
      if (entries.has(path)) throw new Error('exists');
      entries.set(path, []); entries.get(input.path)?.push({ name: input.name, path, directory: true });
      return { path, directory: true } as T;
    }
    if (fixture.failRead) { fixture.failRead = false; throw new Error('unavailable'); }
    const directory = input.directory;
    const children = entries.get(directory);
    if (!children) throw new Error('unavailable');
    return { directory, parent: directory === cwd ? 'E:/' : directory === 'E:/' ? '' : cwd,
      entries: children, truncated: false, ...(directory ? {} : { shortcuts }) } as T;
  };
  const controller = new ChatController(() => ({ start() {}, stop() {}, request }));
  // This fixture has a request transport but no live connection to deliver status events.
  withGuiToolWatch(controller.guiTools.workspace, (_body, _receive, unavailable) => {
    unavailable('legacy');
    return () => {};
  });
  if (controller.guiTools.git.sync) withGuiToolWatch(controller.guiTools.git.sync, getGuiToolWatch(sync));
  Object.assign(controller.snapshot(), { ready: true, draftProject: projects[0],
    threads: [{ id: 'existing', cwd, preview: '', updatedAt: 1 }] });
  const setReady = (ready: boolean) => {
    Object.assign(controller.snapshot(), { ready });
    controller.setWorkspaceBusy(false);
  };
  return { controller, fixture: Object.assign(fixture, { setReady }) };
}
