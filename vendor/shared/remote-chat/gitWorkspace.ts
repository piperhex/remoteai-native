export interface GitStatus {
  cwd: string;
  branch: string | null;
  branches: { name: string; occupied: boolean }[];
  changedFiles: number;
  isWorktree: boolean;
  worktrees?: import('./gitExtras/workspace').GitWorktree[];
}

export type GitRequest = { operation: 'status'; cwd: string; includeWorktrees?: boolean }
  | { operation: 'switch'; cwd: string; branch: string; create: boolean }
  | { operation: 'createWorktree'; cwd: string; branch: string };

export type GitWorkspaceClient = (request: GitRequest) => Promise<GitStatus>;
