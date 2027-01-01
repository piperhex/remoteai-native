import { workspaceWatch } from './gitWorkspaceWatch';
import type { GitWorkspaceState } from './gitWorkspaceModel';
import type { GitClient, GitHistory, GitRepository, GitRepositoryEntry } from './gitTypes';
import { childFirst, fileOwner, localPath, readWorkspaces, selectedByRepository,
  workspaceFiles, workspacePath } from './gitWorkspaceModel';
import { commitWorkspace } from './gitWorkspaceCommit';
import { hasStaged, localSelection } from './gitExtras/staging';

/** Project-relative paths are presentation identities; each native request retains its real repository cwd. */
export function createGitWorkspaceClient(source: GitClient, cwd: string) {
  let discovered: Promise<GitRepositoryEntry[]> | undefined;
  const pendingReferences = new Map<string, string>();
  const onCommitted = (entry: GitRepositoryEntry, hash: string) => {
    if (entry.path && !entry.independent) pendingReferences.set(entry.path, hash);
  };
  const entries = () => {
    discovered ??= source.repository(cwd, true).then(value => value.repositories
      ?? [{ root: cwd, path: '', available: true }]).catch(error => { discovered = undefined; throw error; });
    return discovered;
  };
  const rootEntry = async () => (await entries())[0];
  const repository = (list: GitRepositoryEntry[], repositories: GitRepository[]) => {
    return { ...repositories[0], repositories: list,
      ahead: source.sync && repositories[0].syncVersion === 1
        ? repositories.reduce((total, repository) => total + repository.ahead, 0) : repositories[0].ahead,
      behind: repositories.reduce((total, repository) => total + repository.behind, 0) };
  };
  const changes = (list: GitRepositoryEntry[], states: GitWorkspaceState[]) => {
    const integration = states.find(state => state.changes.integration);
    const files = workspaceFiles(states);
    const pendingSelection = files.filter(file => pendingReferences.has(file.path)
      && (!hasStaged(file) || file.indexGitlink === pendingReferences.get(file.path))
      && states.some(state => state.entry.path === file.path
        && state.changes.head === pendingReferences.get(file.path)))
      .map(({ path, version }) => ({ path, version }));
    // Carry generated references into the remaining selection once after a partial submission.
    pendingReferences.clear();
    return { ...states[0].changes, files, pendingSelection,
      updateBackup: integration?.changes.updateBackup ?? null,
      repositories: list.length > 1 ? list : undefined, workspaces: states.map(state => state.changes),
      integration: integration ? { ...integration.changes.integration!,
        version: JSON.stringify([integration.entry.root, integration.changes.integration!.version]) } : null };
  };
  const history = (entry: GitRepositoryEntry, page: GitHistory) => {
    return { ...page, commits: page.commits.map(commit => ({ ...commit,
      repository: entry.root, repositoryPath: entry.path })) };
  };
  const client: GitClient = {
    watch: source.watch && workspaceWatch(source.watch, { entries, changes, repository, history }),
    checks: source.checks,
    staging: source.staging, timeline: source.timeline, sync: source.sync,
    workspace: source.workspace && (async (root, request) => {
      if ((request.action === 'diffContext' || request.action === 'diffBlame') && request.target.kind === 'working') {
        const entry = fileOwner(await entries(), request.target.path);
        const path = localPath(entry, request.target.path);
        return source.workspace!(entry.root, { ...request, target: { ...request.target, path } });
      }
      return source.workspace!(root, request);
    }),
    settings: source.settings,
    repository: async () => {
      const list = await entries();
      const results = await Promise.allSettled(list.filter(entry => entry.available)
        .map(entry => source.repository(entry.root)));
      const repositories = results.map(result => {
        if (result.status === 'rejected') throw result.reason;
        return result.value;
      });
      return repository(list, repositories);
    },
    changes: async () => {
      const list = await entries();
      const states = await readWorkspaces(source, list);
      return changes(list, states);
    },
    history: async (root, skip) => {
      const list = await entries();
      // A removed or deinitialized checkout returns to the project repository on refresh.
      const entry = list.find(entry => entry.available && entry.root === root) ?? list[0];
      const page = await source.history(entry.root, skip);
      return history(entry, page);
    },
    commitFiles: (root, commit) => source.commitFiles(root, commit),
    diff: async (root, path, commit) => {
      if (commit) return source.diff(root, path, commit);
      const entry = fileOwner(await entries(), path);
      return source.diff(entry.root, localPath(entry, path));
    },
    commit: async request =>
      commitWorkspace({ client: source, entries: await entries(), request, push: false, onCommitted }),
    commitAndPush: async request =>
      commitWorkspace({ client: source, entries: await entries(), request, push: true, onCommitted }),
    generateMessage: async request => {
      const states = await readWorkspaces(source, await entries());
      const groups = selectedByRepository(states, request.files);
      const messages: string[] = [];
      for (const state of states.filter(state => groups.has(state.entry.root))) {
        const files = groups.get(state.entry.root)!;
        const result = await source.generateMessage({ ...request, cwd: state.entry.root,
          ...(request.selection && { selection: localSelection(request.selection, state.entry, files) }),
          head: state.changes.head, files });
        messages.push(result.message);
      }
      return { message: messages.join('\n\n') };
    },
    fileAction: async request => {
      const states = await readWorkspaces(source, await entries());
      if (states[0].changes.head !== request.head) {
        throw new Error('client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles');
      }
      const groups = selectedByRepository(states, request.files);
      for (const state of states.filter(state => groups.has(state.entry.root))) {
        await source.fileAction({ ...request, cwd: state.entry.root,
          head: state.changes.head, files: groups.get(state.entry.root)! });
      }
    },
    action: async request => {
      const list = await entries();
      const root = await source.changes(list[0].root);
      if (root.head !== request.head || root.branch !== request.branch) {
        throw new Error('client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles');
      }
      // A legacy push dialog only identifies the project branch. Never publish a child implicitly.
      // Workflow-capable hosts receive one separately confirmed sync request per selected repository.
      if (list.length === 1 || request.action === 'switch' || request.action === 'push') {
        await source.action({ ...request, cwd: (await rootEntry()).root });
        discovered = undefined; return;
      }
      for (const entry of childFirst(list.filter(entry => entry.available))) {
        const repository = await source.repository(entry.root);
        if (request.action === 'fetch' ? !repository.remotes.length : !repository.upstream) continue;
        const state = await source.changes(entry.root);
        await source.action({ ...request, cwd: entry.root, head: state.head, branch: state.branch });
      }
      discovered = undefined;
    },
    revision: async request => { await source.revision(request); discovered = undefined; },
    conflict: async (_cwd, path) => {
      const entry = fileOwner(await entries(), path);
      const value = await source.conflict(entry.root, localPath(entry, path));
      return { ...value, path: workspacePath(entry, value.path) };
    },
    resolveConflict: async request => {
      const entry = fileOwner(await entries(), request.path);
      await source.resolveConflict({ ...request, cwd: entry.root, path: localPath(entry, request.path) });
    },
    continueIntegration: async (_cwd, snapshot) => {
      const [root, version] = JSON.parse(snapshot) as [string, string];
      await source.continueIntegration(root, version);
    },
  };
  return { client, refreshRepositories: () => { discovered = undefined; } };
}
