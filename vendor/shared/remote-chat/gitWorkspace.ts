export interface WorkspaceBranch {
  name: string;
  occupied: boolean;
}

export interface RemoteWorkspaceBranch extends WorkspaceBranch {
  reference: string;
  localBranch: string;
  create: boolean;
}

export interface GitStatus {
  cwd: string;
  branch: string | null;
  branches: WorkspaceBranch[];
  /** Present on request when a remote is configured and the host supports remote checkouts. */
  remoteBranches?: RemoteWorkspaceBranch[];
  changedFiles: number;
  isWorktree: boolean;
  worktrees?: import('./gitExtras/workspace').GitWorktree[];
}

export type GitRequest = { operation: 'status'; cwd: string; includeWorktrees?: boolean; includeRemoteBranches?: boolean }
  | { operation: 'switch'; cwd: string; branch: string; create: boolean }
  | { operation: 'switchRemote'; cwd: string; reference: string; localBranch: string }
  | { operation: 'fetch'; cwd: string }
  | { operation: 'createWorktree'; cwd: string; branch: string };

export type GitWorkspaceClient = (request: GitRequest) => Promise<GitStatus>;

export type BranchChoice = WorkspaceBranch | RemoteWorkspaceBranch;

export function branchKey(item: BranchChoice) {
  return 'reference' in item ? item.reference : `refs/heads/${item.name}`;
}

export function currentBranch(item: BranchChoice, status: GitStatus) {
  return 'reference' in item ? !item.create && item.localBranch === status.branch : item.name === status.branch;
}

/** Only a checked-out local branch is selected. Its upstream can point at a different commit. */
export function branchOption(item: BranchChoice, status: GitStatus) {
  const current = currentBranch(item, status);
  const selected = current && !('reference' in item);
  const destination = current ? 'client.git.currentBranch' : 'client.gitSync.sourceBranch';
  return { selected, disabled: current || item.occupied,
    destination: 'reference' in item && item.create ? 'client.gitSync.createBranch' : destination } as const;
}

/** Keep local names and remote refs distinct even if a local branch is literally named origin/topic. */
export function checkoutRequest(cwd: string, item: BranchChoice) {
  return 'reference' in item
    ? { operation: 'switchRemote' as const, cwd, reference: item.reference, localBranch: item.localBranch }
    : { operation: 'switch' as const, cwd, branch: item.name, create: false };
}
