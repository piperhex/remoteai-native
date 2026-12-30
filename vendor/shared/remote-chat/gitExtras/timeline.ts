import type { GitCommit, GitDiff, GitHistory, GitIntegration } from '../gitTypes';

export interface TimelineFilters {
  text?: string;
  author?: string;
  branch?: string;
  since?: string;
  until?: string;
  path?: string;
  matchCase?: boolean;
  firstParent?: boolean;
  hideMerges?: boolean;
}

export type TimelineMode = 'cherryPick' | 'revert' | 'undo' | 'reword' | 'rebase';
export type ReplayStep = { commit: string; operation: 'pick' | 'fixup' | 'squash' | 'drop' };
export interface TimelinePreview { commit: GitCommit; message: string; branches: string[] }
export interface TimelineChanges {
  version: string;
  integration?: GitIntegration['kind'] | null;
  affected: string[];
  unresolved: string[];
  resolved: string[];
  selected?: { path: string; ours: boolean; theirs: boolean; version: string } | null;
}
export interface FileLineRange { start: number; end: number }

/** The project browser exposes only these two read operations to its embedded file view. */
export type FileHistoryRequest =
  | { action: 'fileHistory'; path: string; range?: FileLineRange; skip: number; head?: string; revision?: string;
      baseline?: boolean; pageOffset?: number }
  | { action: 'revisionFile'; path: string; commit: string; previous?: boolean; head?: string };
export type TimelineRequest =
  | { action: 'search'; filters: TimelineFilters; skip: number }
  | { action: 'resolve'; target: string }
  | { action: 'unpicked'; branch: string }
  | { action: 'details'; commit: string }
  | { action: 'compare'; from: string; to?: string; path?: string; ignoreWhitespace?: boolean }
  | { action: 'plan'; commit: string }
  | { action: 'conflicts'; path?: string }
  | FileHistoryRequest
  | { action: 'apply'; commit: string; head: string; branch: string; mode: TimelineMode;
      message?: string; steps?: ReplayStep[]; mainline?: number }
  | { action: 'integration'; mode: 'abort' | 'skip'; version: string }
  | { action: 'acceptSide'; path: string; version: string; side: 'ours' | 'theirs' }
  | { action: 'reopen'; path: string; version: string };

export type TimelineResponse =
  | { kind: 'history'; history: GitHistory }
  | { kind: 'resolved'; commit: GitCommit }
  | { kind: 'unpicked'; hashes: string[] }
  | { kind: 'details'; details: TimelinePreview }
  | { kind: 'diff'; diff: GitDiff }
  | { kind: 'plan'; commits: GitCommit[] }
  | { kind: 'conflicts'; state: TimelineChanges }
  | { kind: 'fileHistory'; history: GitHistory; head: string; link?: string | null; baseline?: string | null }
  | { kind: 'revisionFile'; commit: GitCommit; path: string; text: string; truncated: boolean; diff: GitDiff }
  | { kind: 'done'; backup?: string | null };

export type TimelineClient = (cwd: string, request: TimelineRequest) => Promise<TimelineResponse>;
