import type { ProjectBlame } from '../../project-browser/protocol';
import type { GitCommitFile, GitReviewScope } from '../gitTypes';

export interface GitSave { id: string; name: string; date: string; pinned: boolean }
export interface GitWorktree {
  path: string; head: string; branch: string | null; current: boolean; primary: boolean;
  locked: boolean; prunable: boolean; dirty: boolean | null; removable?: boolean;
}
export interface GitGroup { name: string; paths: string[] }
export interface GitSaveInput {
  head: string; files: { path: string; version: string }[];
  name: string; keepIndex: boolean; includeUntracked: boolean;
}
export interface GitTreePair { left: string; right: string }
export interface GitTreeDelta { path: string; status: string; safe: boolean }
export interface GitPrSummary {
  number: number; title: string; url: string; state: string; isDraft: boolean;
  headRefOid: string; baseRefName: string; baseRefOid: string; headRefName: string; author: { login: string } | null;
}
export interface PrNote { author: string; body: string; path?: string; line?: number; side?: string }
export interface GitPr extends GitPrSummary {
  body: string; files: { path: string; additions: number; deletions: number }[];
  checks: { name: string; status: string }[]; notes: PrNote[];
  reviews: { author: string; state: string }[]; mergeable: string; reviewDecision: string;
  moreNotes: boolean;
}
export type PrDecision = 'comment' | 'approve' | 'requestChanges';
export type MergeStyle = 'merge' | 'squash' | 'rebase';
export type PrStatus = 'open' | 'closed' | 'merged' | 'all';
export interface GitPrTarget { number: number; oid: string; url: string; base: string; baseOid: string }
export interface GitPrCreation {
  head: string; branch: string; remote: string | null; source: string; sourceRepo: string;
  base: string; url: string;
}
export interface GitPrLine { path: string; line: number; side: 'LEFT' | 'RIGHT' }
export interface PatchContent { patch: string; version: string }
export type DiffContextTarget =
  | { kind: 'revision'; path: string; commit: string }
  | { kind: 'staging'; file: GitSaveInput['files'][number]; head: string | null; scope: GitReviewScope;
      digest: string; ignoreWhitespace?: boolean }
  | { kind: 'working'; path: string; version: string }
  | { kind: 'saved'; path: string; id: string };
export interface DiffContext { lines: number; text?: string }
export type DiffBlame = Pick<ProjectBlame, 'commits' | 'ranges'>;
export type DiffSide = 'left' | 'right';
export type WorkspaceRequest =
  | { action: 'diffContext'; target: DiffContextTarget; preview: boolean }
  | { action: 'diffBlame'; target: DiffContextTarget; side: DiffSide }
  | { action: 'saves' }
  | { action: 'save'; input: GitSaveInput; shelve: boolean }
  | { action: 'savedFiles'; id: string }
  | { action: 'savedDiff'; id: string; path: string }
  | { action: 'applySave'; id: string; paths: string[]; restoreIndex: boolean; head: string }
  | { action: 'shelfEdit'; id: string; name: string | null }
  | { action: 'patch'; head: string; files: GitSaveInput['files']; selection?: import('./staging').CommitSelection }
  | { action: 'patchCheck'; patch: string }
  | { action: 'applyPatch'; input: PatchContent }
  | { action: 'groups' }
  | { action: 'setGroups'; version: string; groups: GitGroup[] }
  | { action: 'ignore'; file: GitSaveInput['files'][number]; local: boolean }
  | { action: 'trees' }
  | { action: 'newTree'; branch: string; base: string; existing: boolean }
  | { action: 'manageTree'; path: string; head: string; operation: 'lock' | 'unlock' | 'move' | 'remove'; name?: string }
  | { action: 'pruneTrees'; paths: string[] }
  | { action: 'treeFiles'; pair: GitTreePair }
  | { action: 'treeDiff'; pair: GitTreePair; path: string; version: string }
  | { action: 'acceptPreview' | 'acceptFiles'; pair: GitTreePair; paths: string[]; version: string }
  | { action: 'pullRequests'; state: PrStatus; query: string; limit: number }
  | { action: 'pullRequest'; number: number }
  | { action: 'pullDiff'; pr: GitPrTarget; path: string }
  | { action: 'prCreateTarget' }
  | { action: 'newPr'; head: string; target: GitPrCreation; title: string; body: string; draft: boolean; base: string }
  | { action: 'prReview'; pr: GitPrTarget; decision: PrDecision; body: string; line?: GitPrLine }
  | { action: 'prCheckout'; pr: GitPrTarget; head: string; branch: string | null }
  | { action: 'prMerge'; pr: GitPrTarget; method: MergeStyle };

export type WorkspaceResponse =
  | ({ kind: 'diffContext' } & DiffContext)
  | ({ kind: 'diffBlame' } & DiffBlame)
  | { kind: 'saves'; saves: GitSave[] }
  | { kind: 'files'; files: GitCommitFile[] }
  | { kind: 'diff'; text: string; truncated: boolean }
  | { kind: 'checked'; paths: string[]; version: string }
  | { kind: 'groups'; groups: GitGroup[]; version: string }
  | { kind: 'trees'; trees: GitWorktree[] }
  | { kind: 'treeFiles'; files: GitTreeDelta[]; version: string }
  | { kind: 'pullRequests'; prs: GitPrSummary[] }
  | { kind: 'pullRequest'; pr: GitPr }
  | { kind: 'prCreateTarget'; target: GitPrCreation }
  | { kind: 'done' };

export type WorkspaceCall = (cwd: string, request: WorkspaceRequest) => Promise<WorkspaceResponse>;
