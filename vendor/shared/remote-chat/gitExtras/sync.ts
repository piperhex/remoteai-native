import type { GitCommitFile, GitDiff, GitStrategy } from '../gitTypes';
import type { GitProjectReply, GitProjectRequest } from './project';

/** A preview pins both endpoints. An empty tracking ref means this is a first publication. */
export interface SyncSnapshot { head: string | null; branch: string | null }
export interface SyncRemote {
  name: string; url: string; pushUrl: string; version: string; multiple: boolean;
  redacted?: boolean; differentPush?: boolean;
}
export interface SyncRef {
  name: string; ref: string; id: string; commit: string | null; occupied: boolean;
  kind: 'branch' | 'remote' | 'tag';
}
export interface SyncRepository extends SyncSnapshot {
  root: string; refs: SyncRef[]; remotes: SyncRemote[];
  upstream: { remote: string; target: string } | null;
  shallow: boolean; mappings: string[]; dirty: boolean;
}
export interface SyncDestination {
  remote: string; version: string; target: string; expected: string | null;
  source?: { branch: string; id: string };
}
export interface PushTarget extends SyncDestination, SyncSnapshot {
  root: string; setUpstream: boolean;
}
export interface SyncCommit { hash: string; subject: string; author: string; date: string }
export type SyncMethod = GitStrategy | 'ffOnly';
export type SyncMode = 'fetch' | 'pull' | 'update' | 'push' | 'commitPush' | 'branches' | 'tags'
  | 'remotes' | 'setup' | 'createBranch' | 'createTag' | 'mappings';
export interface SyncLocation {
  root?: string; commit?: string; destination?: SyncDestination; source?: string;
  setUpstream?: boolean;
}
export interface SyncDialog extends SyncLocation { mode: SyncMode }
type Guarded = { snapshot: SyncSnapshot };
type WithRemote = { remote: string; version: string };
type Destination = { destination: SyncDestination };
type SyncWrite =
  | ({ action: 'push'; setUpstream: boolean } & Destination)
  | ({ action: 'pull'; method: SyncMethod; update: boolean } & Destination)
  | ({ action: 'fetch'; full?: boolean } & WithRemote)
  | { action: 'createBranch'; branch: string; from: string; checkout: boolean }
  | { action: 'renameBranch'; branch: string; id: string; name: string }
  | { action: 'switchBranch'; reference: string; id: string }
  | { action: 'integrate'; reference: string; id: string; method: SyncMethod }
  | { action: 'deleteBranch'; branch: string; id: string }
  | { action: 'createTag'; tag: string; from: string; message?: string }
  | { action: 'deleteTag'; tag: string; id: string }
  | { action: 'restore'; reference: string; id: string }
  | ({ action: 'pushTag'; tag: string; id: string } & WithRemote)
  | { action: 'addRemote'; name: string; url: string }
  | ({ action: 'editRemote'; url: string } & WithRemote)
  | ({ action: 'removeRemote' } & WithRemote)
  | { action: 'mapRepository'; path: string; include: boolean };

export type SyncRequest =
  | GitProjectRequest
  | { action: 'inspect' }
  | { action: 'scan' }
  | { action: 'init'; branch: string }
  | { action: 'clone'; url: string; depth?: number; recursive?: boolean }
  | ({ action: 'preview'; incoming: boolean; skip: number } & Guarded & Destination)
  | ({ action: 'checkPush' } & Guarded & Destination)
  | { action: 'compare'; from: string; to: string | null; path?: string }
  | (Guarded & SyncWrite);

export type SyncResponse =
  | { kind: 'project'; reply: GitProjectReply }
  | { kind: 'repository'; repository: SyncRepository }
  | { kind: 'candidates'; paths: string[]; limited: boolean }
  | { kind: 'preview'; commits: SyncCommit[]; hasMore: boolean; total: number; diverged: boolean }
  | { kind: 'files'; files: GitCommitFile[] }
  | ({ kind: 'diff' } & GitDiff)
  | { kind: 'done' };

export type SyncClient = (cwd: string, request: SyncRequest) => Promise<SyncResponse>;

export async function inspectSync(sync: SyncClient, root: string) {
  const response = await sync(root, { action: 'inspect' });
  if (response.kind !== 'repository') throw new Error('client.gitSync.unavailable');
  return response.repository;
}

export function snapshotOf({ head, branch }: SyncSnapshot): SyncSnapshot {
  return { head, branch };
}

export function destinationOf({ remote, version, target, expected, source }: SyncDestination): SyncDestination {
  return { remote, version, target, expected, ...(source && { source }) };
}

/** Reject embedded credentials on the viewer before a URL can cross the remote connection. */
export function validRemoteUrl(raw: string) {
  const value = raw.trim();
  if (!value || value.length > 2048 || /[\s\\\0?#]/.test(value)) return false;
  try {
    const decoded = decodeURIComponent(value);
    if (/(?:github_pat_|ghp_|glpat-|token=|api_key=|password=)/i.test(decoded)) return false;
    if (/^[a-zA-Z0-9_][.a-zA-Z0-9_-]*@[a-zA-Z0-9_][.a-zA-Z0-9_-]*:(?!-)[^@:]+$/.test(value)) return true;
    if (!/^(?:https|ssh):\/\//.test(value)) return false;
    const url = new URL(value);
    if (!url.hostname || url.hostname.startsWith('-') || url.password || url.pathname.length < 2) return false;
    return !url.username || (url.protocol === 'ssh:' && /^[a-zA-Z0-9_][.a-zA-Z0-9_-]*$/.test(url.username));
  } catch { return false; }
}
