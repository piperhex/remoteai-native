import type { SyncClient, SyncResponse } from './sync';

export type Hosting = 'github' | 'gitlab';
export type GitIdentity =
  | { method: 'system' }
  | { method: 'https'; username: string; secret: string }
  | { method: 'ssh'; keyPath: string; passphrase: string }
  | { method: 'account'; session: string };

export interface GitConnection {
  url: string;
  identity: GitIdentity;
  fingerprint?: string;
}

export type GitProjectTask =
  | { kind: 'init'; branch: string }
  | { kind: 'clone'; depth?: number; recursive: boolean; remember: boolean; connection: GitConnection }
  | { kind: 'test'; saveFor?: string; connection: GitConnection }
  | { kind: 'forget'; url: string; remote: string }
  | { kind: 'login'; provider: Hosting; server: string; token: string }
  | { kind: 'githubDevice' }
  | { kind: 'more'; session: string }
  | { kind: 'logout'; session: string };

export type GitProjectRequest =
  | { action: 'startProject'; task: GitProjectTask }
  | { action: 'projectStatus' | 'cancelProject'; job: string };

export interface HostedRepository { name: string; url: string; private: boolean }
export interface GitAccount {
  kind: 'repositories'; username: string; session: string; items: HostedRepository[]; more: boolean;
}
export type GitProgress = {
  kind: 'running'; phase: 'starting' | 'receiving' | 'resolving' | 'checkout' | 'submodules';
  percent?: number; code?: string;
};
export type GitProjectResult =
  | { kind: 'created'; cwd: string; saveFailed: boolean; partial?: boolean }
  | { kind: 'verified' }
  | { kind: 'trust'; fingerprint: string }
  | GitAccount;
export type GitProjectReply =
  | { kind: 'started'; job: string }
  | { kind: 'failed'; message: string }
  | GitProgress | GitProjectResult;

export const UPDATE_HOST = 'client.gitSync.unavailable';
export const CANCELLED = 'client.gitProject.cancelled';

/** A terminal worker reply differs from a failure to read or cancel that worker. */
export class ProjectFailure extends Error {}

export async function callProject(sync: SyncClient | undefined, cwd: string, input: GitProjectRequest) {
  if (!sync) throw new Error(UPDATE_HOST);
  return projectReply(await sync(cwd, input));
}

export function projectReply(response: SyncResponse) {
  if (response.kind !== 'project') throw new Error(UPDATE_HOST);
  if (response.reply.kind === 'failed') throw new ProjectFailure(response.reply.message);
  return response.reply;
}
