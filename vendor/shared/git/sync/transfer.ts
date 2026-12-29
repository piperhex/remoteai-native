import type { GitClient, GitCommitRequest, GitRepositoryEntry } from '../../remote-chat/gitTypes';
import { planCommit, type Plan } from '../../remote-chat/gitWorkspaceCommit';
import { childFirst } from '../../remote-chat/gitWorkspaceModel';
import {
  inspectSync, snapshotOf, type PushTarget, type SyncClient, type SyncDestination, type SyncDialog,
  type SyncMethod, type SyncMode, type SyncRepository, type SyncRequest,
} from '../../remote-chat/gitExtras/sync';
import { gitErrorText } from '../../remote-chat/useGitRequests';

export type TransferMode = Extract<SyncMode, 'push' | 'commitPush' | 'pull' | 'update' | 'fetch'>;
export interface Target {
  entry: GitRepositoryEntry;
  repo?: SyncRepository;
  plan?: Plan;
  selected: boolean;
  source: string;
  remote: string;
  target: string;
  setUpstream: boolean;
  full: boolean;
  allRemotes: boolean;
  editing?: boolean;
  fetched?: { remote: string; error?: string };
  previewKey: string;
  state: 'idle' | 'working' | 'failed' | 'done' | 'skipped';
  error?: string;
}
export type Ready = Target & { repo: SyncRepository };
export const ready = (target: Target): target is Ready => !!target.repo;
export const isPush = (mode: TransferMode) => mode === 'push' || mode === 'commitPush';
export const isPull = (mode: TransferMode) => mode === 'pull' || mode === 'update';
export const autoFetch = (mode: TransferMode) => isPull(mode) || mode === 'push';

interface PlanInput {
  sync: SyncClient;
  source: GitClient;
  dialog: SyncDialog;
  entries: GitRepositoryEntry[];
  focused: string;
  request?: GitCommitRequest;
  active?: () => boolean;
}

function pathsFor(entry: GitRepositoryEntry, repo: SyncRepository, dialog: SyncDialog) {
  const current = dialog.root === entry.root;
  const source = (current && dialog.source) || repo.branch || '';
  const upstream = source === repo.branch ? repo.upstream : null;
  const selected = current && dialog.destination;
  const remote = (selected && selected.remote) || upstream?.remote
    || repo.remotes.find(row => row.name === 'origin')?.name || repo.remotes[0]?.name || '';
  const target = (selected && selected.target) || upstream?.target || source;
  return { source, remote, target, setUpstream: current ? dialog.setUpstream ?? !upstream : !upstream };
}

async function buildRow(input: PlanInput, entry: GitRepositoryEntry, plan?: Plan): Promise<Target> {
  const { dialog, sync, focused } = input;
  const row: Target = { entry, plan, selected: false, state: 'idle', source: '', remote: '', target: '',
    full: false, allRemotes: false, setUpstream: false, previewKey: '' };
  if (!entry.available) return row;
  try {
    const repo = await inspectSync(sync, entry.root);
    if (repo.root !== entry.root || (plan && (repo.head !== plan.head || repo.branch !== plan.branch))) {
      throw new Error('client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles');
    }
    const all = !dialog.root && (dialog.mode === 'update' ? !!repo.upstream
      : dialog.mode === 'fetch' && !!repo.remotes.length);
    return { ...row, ...pathsFor(entry, repo, dialog), repo, selected: !!plan || all || entry.root === focused,
      allRemotes: dialog.mode === 'fetch' && repo.remotes.length > 1 };
  } catch (error) { return { ...row, error: gitErrorText(error) }; }
}

export async function prepareTargets(input: PlanInput) {
  const { source, entries, request } = input;
  const plans = request ? await planCommit(source, entries, request) : undefined;
  const list = plans?.map(plan => plan.entry) ?? entries;
  const targets: Target[] = [];
  // Limit subprocess pressure on projects with many submodules. Preserve stable visual order.
  for (let i = 0; i < list.length; i += 4) {
    if (input.active && !input.active()) throw new Error('client.gitSync.cancelled');
    const batch = list.slice(i, i + 4);
    targets.push(...await Promise.all(batch.map((entry, index) => buildRow(input, entry, plans?.[i + index]))));
  }
  return targets;
}

export function destination(row: Ready): SyncDestination {
  const { repo, source, remote, target } = row;
  const alternate = source && source !== repo.branch
    ? repo.refs.find(item => item.kind === 'branch' && item.name === source) : undefined;
  return { remote, target,
    version: repo.remotes.find(item => item.name === remote)?.version ?? '',
    expected: repo.refs.find(item => item.ref === 'refs/remotes/' + remote + '/' + target)?.id ?? null,
    ...(alternate && { source: { branch: alternate.name, id: alternate.id } }),
  };
}

export function pushTarget(row: Ready): PushTarget {
  return { ...snapshotOf(row.repo), ...destination(row), root: row.entry.root, setUpstream: row.setUpstream };
}

export function previewKey(row: Ready, mode: TransferMode) {
  return JSON.stringify([mode, row.entry.root, snapshotOf(row.repo), destination(row)]);
}

export function validTarget(row: Ready, mode: TransferMode) {
  const remote = row.repo.remotes.find(item => item.name === row.remote);
  if (row.editing || !remote || remote.multiple) return false;
  if (mode === 'fetch') return !row.allRemotes || !row.repo.remotes.some(item => item.multiple);
  if (autoFetch(mode) && (row.fetched?.remote !== row.remote || row.fetched.error)) return false;
  if (!row.source || !row.target.trim()) return false;
  if (row.source !== row.repo.branch && !destination(row).source) return false;
  if (mode === 'push' && !row.repo.head && !destination(row).source) return false;
  if (isPull(mode) && !destination(row).expected) return false;
  return true;
}

export function confirmedTargets(rows: Target[], mode: TransferMode): Ready[] {
  const selected = rows.filter(row => row.selected);
  const usable = selected.filter(ready).filter(row => validTarget(row, mode)
    && (mode === 'fetch' || previewKey(row, mode) === row.previewKey));
  if (usable.length !== selected.length || (mode === 'commitPush' && usable.length !== rows.length)) return [];
  return usable;
}

export async function executeOne(sync: SyncClient, root: string, request: SyncRequest) {
  const response = await sync(root, request);
  if (response.kind !== 'done') throw new Error('client.gitSync.unavailable');
}

function transferRequest(row: Ready, mode: TransferMode, method: SyncMethod): SyncRequest {
  const snapshot = snapshotOf(row.repo);
  const dest = destination(row);
  if (mode === 'fetch') return {
    action: 'fetch', snapshot, remote: row.remote, version: dest.version, full: row.full,
  };
  if (isPull(mode)) return { action: 'pull', snapshot, destination: dest, method, update: mode === 'update' };
  return { action: 'push', snapshot, destination: dest, setUpstream: row.setUpstream };
}

interface ExecuteInput {
  sync: SyncClient;
  rows: Ready[];
  mode: TransferMode;
  method: SyncMethod;
  report: (root: string, state: Target['state'], error?: string) => void;
  active: () => boolean;
}

/** Child failures never publish the corresponding parent. Completed operations are never replayed. */
export async function executeTransfers({ sync, rows, mode, method, report, active }: ExecuteInput) {
  const ordered = childFirst(rows.map(row => row.entry)).map(entry => rows.find(row => row.entry === entry)!);
  let current = ordered[0];
  const completed = new Set<string>();
  try {
    if (mode === 'push' && rows.length > 1) {
      for (const row of ordered) {
        if (!active()) throw new Error('client.gitSync.cancelled');
        current = row;
        await executeOne(sync, row.entry.root, { action: 'checkPush',
          snapshot: snapshotOf(row.repo), destination: destination(row) });
      }
    }
    for (const row of ordered) {
      if (!active()) throw new Error('client.gitSync.cancelled');
      current = row;
      report(row.entry.root, 'working');
      if (mode === 'fetch' && row.allRemotes) {
        for (const remote of row.repo.remotes) {
          if (!active()) throw new Error('client.gitSync.cancelled');
          await executeOne(sync, row.entry.root, { action: 'fetch', snapshot: snapshotOf(row.repo),
            remote: remote.name, version: remote.version });
        }
      } else await executeOne(sync, row.entry.root, transferRequest(row, mode, method));
      completed.add(row.entry.root);
      report(row.entry.root, 'done');
    }
  } catch (error) {
    for (const row of ordered) {
      if (row === current) report(row.entry.root, 'failed', gitErrorText(error));
      else if (!completed.has(row.entry.root)) report(row.entry.root, 'skipped');
    }
    throw error;
  }
}
