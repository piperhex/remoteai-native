import { remoteErrorText as displayError } from '../localization/errors';
import { displayText as t } from '../localization/messages';
import type { GitClient, GitCommitRequest, GitRepositoryEntry } from './gitTypes';
import { childFirst, localPath, parentRepository, readWorkspaces, selectedByRepository } from './gitWorkspaceModel';
import { isMixed, localSelection } from './gitExtras/staging';
import { preflightPush, pushCommit, PushFailure } from './gitExtras/pushCommit';

export interface Plan {
  entry: GitRepositoryEntry; head: string | null; branch: string | null;
  files: GitCommitRequest['files']; references: Map<string, GitRepositoryEntry>;
}

export async function planCommit(client: GitClient, entries: GitRepositoryEntry[], request: GitCommitRequest) {
  const states = await readWorkspaces(client, entries);
  if (states[0]?.changes.head !== request.head || !request.files.length) {
    throw new Error('client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles');
  }
  const selected = selectedByRepository(states, request.files);
  const plans = new Map<string, Plan>();
  const include = (entry: GitRepositoryEntry): Plan => {
    let plan = plans.get(entry.root);
    if (!plan) {
      const state = states.find(state => state.entry.root === entry.root)!;
      plan = { entry, head: state.changes.head, branch: state.changes.branch,
        files: selected.get(entry.root) ?? [], references: new Map() };
      plans.set(entry.root, plan);
    }
    return plan;
  };
  for (const state of states.filter(state => selected.has(state.entry.root))) {
    let entry = state.entry;
    include(entry);
    let parent = parentRepository(entries, entry);
    while (parent) {
      include(parent).references.set(localPath(parent, entry.path), entry);
      entry = parent; parent = parentRepository(entries, entry);
    }
  }
  // A selected existing reference also depends on publishing the child's current commit.
  for (const entry of entries.filter(entry => entry.available && entry.path && !entry.independent)) {
    const parent = parentRepository(entries, entry)!;
    if (plans.get(parent.root)?.files.some(file => file.path === localPath(parent, entry.path))) include(entry);
  }
  for (const state of states.filter(state => plans.has(state.entry.root))) {
    if (state.changes.integration || state.changes.files.some(file => file.conflict)) {
      throw new Error('client.gitConflict.resolveFirst');
    }
    const paths = new Set(selected.get(state.entry.root)?.map(file => file.path));
    if (!request.selection && state.changes.files.some(file => paths.has(file.path) && isMixed(file))) {
      throw new Error('client.gitStaging.upgradeMixed');
    }
  }
  if (request.selection?.amend && plans.size !== 1) throw new Error('client.gitStaging.amendOne');
  return childFirst([...plans.values()].map(plan => plan.entry)).map(entry => plans.get(entry.root)!);
}

export async function commitSelected(client: GitClient, request: GitCommitRequest, branch: string | null) {
  const { cwd, head, files, selection, message } = request;
  if (!selection) return client.commit({ cwd, head, files, message });
  if (!client.staging) throw new Error('client.gitStaging.unavailable');
  const result = await client.staging(cwd, { action: 'commit', head, files, message, selection, branch });
  if (result.kind !== 'commit') throw new Error('client.gitStaging.unavailable');
  return { hash: result.hash };
}

async function commitPlan(
  client: GitClient, plan: Plan, request: GitCommitRequest, heads: Map<string, string | null>,
) {
  const current = await client.changes(plan.entry.root);
  if (current.head !== plan.head || current.branch !== plan.branch) {
    throw new Error('client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles');
  }
  const files = new Map(plan.files.map(file => [file.path, file]));
  for (const [path, child] of plan.references) {
    const childState = await client.changes(child.root);
    if (childState.head !== heads.get(child.root)) {
      throw new Error('client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles');
    }
    const reference = current.files.find(file => file.path === path);
    if (reference && reference.referenceChanged !== false) files.set(path, reference);
    else files.delete(path);
  }
  if (!files.size) return { hash: current.head, committed: false, branch: current.branch };
  const chosen = [...files.values()].map(({ path, version }) => ({ path, version }));
  const selection = request.selection && localSelection(request.selection, plan.entry, chosen);
  const result = await commitSelected(client, { cwd: plan.entry.root, head: current.head, message: request.message,
    files: chosen, selection }, plan.branch);
  return { ...result, committed: true, branch: current.branch };
}

/** Child commits are published before an ancestor records them. Never roll back completed repositories on failure. */
export async function commitWorkspace(options: {
  client: GitClient; entries: GitRepositoryEntry[]; request: GitCommitRequest; push: boolean;
  onCommitted?: (entry: GitRepositoryEntry, hash: string) => void;
}) {
  const { client, entries, request, push } = options;
  const plans = await planCommit(client, entries, request);
  if (push) await preflightPush(client, plans, request);
  const heads = new Map<string, string | null>();
  const completed: string[] = [];
  let hash = request.head;
  for (const plan of plans) {
    try {
      const result = await commitPlan(client, plan, request, heads);
      heads.set(plan.entry.root, result.hash); hash = result.hash;
      if (result.committed && result.hash) options.onCommitted?.(plan.entry, result.hash);
      if (result.committed && result.hash) completed.push(`${plan.entry.path || plan.entry.root}: `
        + t('client.git.committed', { hash: result.hash.slice(0, 8) }));
      if (push) await pushCommit(client, plan, request, result);
    } catch (error) {
      const message = [...completed, `${plan.entry.path || plan.entry.root}: ${displayError(error)}`].join('\n');
      if (error instanceof PushFailure) throw new PushFailure(message, error.target, error.afterCommit);
      throw new Error(message);
    }
  }
  if (!hash) throw new Error('client.git.selectFilesAndWriteACommitMessage');
  return { hash };
}
