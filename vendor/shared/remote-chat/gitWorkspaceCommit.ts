import { remoteErrorText as displayError } from '../localization/errors';
import { displayText as t } from '../localization/messages';
import type { GitChange, GitChanges, GitClient, GitCommitRequest, GitRepositoryEntry } from './gitTypes';
import { childFirst, localPath, parentLinks, parentRepository, readWorkspaces, selectedByRepository,
  workspacePath } from './gitWorkspaceModel';
import { hasStaged, isMixed, localSelection, type GeneratedGitlink } from './gitExtras/staging';
import { preflightPush, pushCommit, PushFailure } from './gitExtras/pushCommit';

const changed = 'client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles';

type ChildReference = GitRepositoryEntry & { previousIndex?: string };
export interface Plan {
  entry: GitRepositoryEntry; head: string | null; branch: string | null;
  files: GitCommitRequest['files']; references: Map<string, ChildReference>;
}

function verifyChild(file: GitChange | undefined, child: GitChanges | undefined, generated: boolean) {
  if (!child?.head || (!file && !generated)) throw new Error(changed);
  if (!file) return;
  if (!file.submodule || file.conflict || ((file.indexGitlink || file.worktreeGitlink)
    && file.worktreeGitlink !== child.head)) {
    throw new Error(changed);
  }
  // The checked-out commit is the only one we can publish. A different staged OID is user work,
  // never a request to replace that OID or to publish the checkout instead.
  if (hasStaged(file) && file.indexGitlink !== child.head) {
    // On a v1 host a blank worktree column means its checkout still equals the staged pointer.
    if (!generated && !file.indexGitlink && !isMixed(file) && file.referenceChanged === true) return;
    throw new Error(changed);
  }
}

/** The transfer dialog asks for a publish plan. A local-only submission does not have to publish
 * the child of an explicitly selected, already-staged gitlink. */
export async function planCommit(
  client: GitClient, entries: GitRepositoryEntry[], request: GitCommitRequest, pushing = true,
) {
  const states = await readWorkspaces(client, entries);
  if (states[0]?.changes.head !== request.head || !request.files.length) {
    throw new Error('client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles');
  }
  const selected = selectedByRepository(states, request.files);
  const byRoot = new Map(states.map(state => [state.entry.root, state.changes]));
  if (request.parentLinks && JSON.stringify(request.parentLinks) !==
    JSON.stringify(parentLinks(entries, [...byRoot.values()], request.files))) {
    throw new Error(changed);
  }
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
      const path = localPath(parent, entry.path);
      const file = byRoot.get(parent.root)?.files.find(file => file.path === path);
      verifyChild(file, byRoot.get(entry.root), true);
      if (file && hasStaged(file) && (!request.selection || !client.staging)) {
        throw new Error('client.gitStaging.upgradeMixed');
      }
      include(parent).references.set(path, { ...entry, previousIndex: file?.indexGitlink });
      entry = parent; parent = parentRepository(entries, entry);
    }
  }
  for (const state of states) {
    const plan = plans.get(state.entry.root);
    if (!plan) continue;
    const links = state.changes.files.filter(file => file.submodule && !plan.references.has(file.path)
      && plan.files.some(selected => selected.path === file.path));
    for (const file of links) {
      if (isMixed(file) && !file.indexGitlink) throw new Error('client.gitStaging.upgradeMixed');
      if (!pushing) continue;
      const path = workspacePath(state.entry, file.path);
      const child = entries.find(entry => entry.path === path && entry.available && !entry.independent);
      if (!child) throw new Error(changed);
      verifyChild(file, byRoot.get(child.root), false);
      include(child);
    }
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

export async function commitSelected(
  client: GitClient, request: GitCommitRequest, branch: string | null, generated: GeneratedGitlink[] = [],
) {
  const { cwd, head, files, selection, message } = request;
  if (!selection) return client.commit({ cwd, head, files, message });
  if (!client.staging) throw new Error('client.gitStaging.unavailable');
  const options = generated.length ? { ...selection, generatedGitlinks: generated } : selection;
  const result = await client.staging(cwd, { action: 'commit', head, files, message, selection: options, branch });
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
  const generated: GeneratedGitlink[] = [];
  for (const [path, child] of plan.references) {
    const childState = await client.changes(child.root);
    if (childState.head !== heads.get(child.root)) {
      throw new Error('client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles');
    }
    const reference = current.files.find(file => file.path === path);
    if ((child.previousIndex && reference?.indexGitlink !== child.previousIndex)
      || (reference && (!reference.submodule || (hasStaged(reference) && !child.previousIndex)))) {
      throw new Error(changed);
    }
    if (reference?.indexGitlink && reference.referenceChanged !== false) {
      if (!childState.head || childState.head !== reference.worktreeGitlink) throw new Error(changed);
      generated.push({ path, index: reference.indexGitlink, head: childState.head });
    }
    if (reference && reference.referenceChanged !== false) files.set(path, reference);
    else files.delete(path);
  }
  if (!files.size) return { hash: current.head, committed: false, branch: current.branch };
  const chosen = [...files.values()].map(({ path, version }) => ({ path, version }));
  const selection = request.selection && localSelection(request.selection, plan.entry, chosen);
  const result = await commitSelected(client, { cwd: plan.entry.root, head: current.head, message: request.message,
    files: chosen, selection }, plan.branch, generated);
  return { ...result, committed: true, branch: current.branch };
}

/** Child commits are published before an ancestor records them. Never roll back completed repositories on failure. */
export async function commitWorkspace(options: {
  client: GitClient; entries: GitRepositoryEntry[]; request: GitCommitRequest; push: boolean;
  onCommitted?: (entry: GitRepositoryEntry, hash: string) => void;
}) {
  const { client, entries, request, push } = options;
  const plans = await planCommit(client, entries, request, push);
  if (push) {
    await preflightPush(client, plans, request);
    // Remote validation can take time. Recheck parent indexes and all selected versions before
    // the first child write so an intervening edit cannot change a previously confirmed plan.
    if (plans.length > 1) {
      const fresh = await planCommit(client, entries, request);
      if (fresh.length !== plans.length || plans.some((plan, index) => {
        const row = fresh[index];
        return row.entry.root !== plan.entry.root || row.head !== plan.head || row.branch !== plan.branch
          || [...plan.references].some(([path, ref]) => row.references.get(path)?.previousIndex !== ref.previousIndex);
      })) throw new Error(changed);
    }
  }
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
