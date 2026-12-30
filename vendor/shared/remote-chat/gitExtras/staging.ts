import type { GitCommitRequest, GitRepositoryEntry, GitReviewScope } from '../gitTypes';

type Selected = GitCommitRequest['files'][number];

/** Line numbers are zero-based offsets into the exact patch returned with the digest. */
export interface PatchLines {
  digest: string;
  lines: number[];
}

export interface CommitPart extends PatchLines {
  path: string;
  scope: GitReviewScope;
}

export interface CommitSelection {
  parts?: CommitPart[];
  amend?: boolean;
  author?: string;
  signOff?: boolean;
  sign?: boolean;
}

/** Only the workspace coordinator supplies this after a child commit succeeds. */
export interface GeneratedGitlink { path: string; index: string; head: string }

type Snapshot = { head: string | null; files: Selected[] };
type FileSnapshot = { head: string | null; file: Selected };

export type StagingRequest =
  | ({ action: 'stage' | 'unstage'; part?: PatchLines } & Snapshot)
  | ({ action: 'discard'; part: PatchLines } & FileSnapshot)
  | ({ action: 'diff'; scope: GitReviewScope; ignoreWhitespace?: boolean } & FileSnapshot)
  | ({ action: 'source' } & FileSnapshot)
  | ({ action: 'save'; text: string; revision: string } & FileSnapshot)
  | ({ action: 'preview'; selection: CommitSelection } & Snapshot)
  | ({ action: 'commit'; selection: CommitSelection & { generatedGitlinks?: GeneratedGitlink[] };
      message: string; branch: string | null } & Snapshot)
  | { action: 'options' };

export interface StagingDiff {
  kind: 'diff';
  text: string;
  digest: string;
  truncated: boolean;
  canSplit: boolean;
  canEdit: boolean;
}

export type CommitWarning = 'detached' | 'whitespace' | 'crlf' | 'largeFile' | 'published' | 'todo' | 'conflictMarker';

export interface CommitPreview {
  kind: 'preview';
  text: string;
  truncated: boolean;
  warnings: CommitWarning[];
}

export interface CommitOptions {
  kind: 'options';
  messages: string[];
  template: string;
  author: string;
  signed: boolean;
}

export type StagingResponse =
  | StagingDiff
  | CommitPreview
  | CommitOptions
  | { kind: 'source'; text: string; revision: string; readOnly: boolean }
  | { kind: 'commit'; hash: string }
  | { kind: 'done'; saved?: { revision: string; version: string } };

/** Preserve options but send each repository only its own file-relative line selections. */
export function localSelection(
  selection: CommitSelection, entry: GitRepositoryEntry, files: Selected[],
): CommitSelection {
  if (!selection.parts?.length) return selection;
  const prefix = entry.path ? entry.path + '/' : '';
  const names = new Map(files.map(file => [prefix + file.path, file.path]));
  return { ...selection, parts: selection.parts.filter(part => names.has(part.path))
    .map(part => ({ ...part, path: names.get(part.path)! })) };
}

export const hasStaged = (file: { status: string }) => file.status !== '??' && file.status[0] !== ' ';
export const hasUnstaged = (file: { status: string }) => file.status[1] !== ' ';
export const isMixed = (file: { status: string }) => hasStaged(file) && hasUnstaged(file);
