import type { AttachmentReference } from '../conversation/attachmentTypes';
import type { SendInput } from './client/types';

/** Keep different computers' identical paths separate in drafts, directories and conversation history.
 * This key is never passed to an OS. An older host rejects it as a non-absolute path. */
export const PROJECT_PREFIX = 'remoteai-project://';
export const PROJECT_UNAVAILABLE = 'client.cliGui.projectUnavailable';
export interface ProjectLocation { deviceId: string; cwd: string }

export function projectDeviceId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(value)
    && value !== '00000000-0000-0000-0000-000000000000';
}

function validPath(cwd: string) {
  return cwd.length <= 4096 && /^(?:[a-z]:[/\\]|\/(?!\/))/iu.test(cwd)
    && !/[\x00-\x1f\x7f]/u.test(cwd) && !cwd.split(/[/\\]/u).some(part => part === '..' || part === '.');
}

export function projectLocation(key?: string | null): ProjectLocation | undefined {
  if (!key?.startsWith(PROJECT_PREFIX)) return;
  const index = key.indexOf('/', PROJECT_PREFIX.length);
  const deviceId = key.slice(PROJECT_PREFIX.length, index);
  const cwd = key.slice(index + 1);
  if (index !== -1 && projectDeviceId(deviceId) && validPath(cwd)) return { deviceId, cwd };
}

export function projectKey(deviceId: string, cwd: string) {
  if (!projectDeviceId(deviceId) || !validPath(cwd)) throw new Error(PROJECT_UNAVAILABLE);
  return PROJECT_PREFIX + deviceId + '/' + cwd;
}

/** Compare on the project computer's OS, even when the agent runs a different OS. */
export function projectRelative(root: ProjectLocation, path: string) {
  const file = projectLocation(path);
  if (!file || root.deviceId !== file.deviceId) throw new Error('client.cliGui.unsupportedContent');
  const windows = /^[a-z]:/iu.test(root.cwd);
  const parts = (cwd: string) => (windows ? cwd.replaceAll('\\', '/') : cwd).split('/').filter(Boolean);
  const folder = parts(root.cwd);
  const selected = parts(file.cwd);
  if (windows !== /^[a-z]:/iu.test(file.cwd)
    || folder.some((part, index) => windows ? selected[index]?.toLowerCase() !== part.toLowerCase()
      : selected[index] !== part)) throw new Error('client.cliGui.unsupportedContent');
  return selected.slice(folder.length).join('/');
}

export function projectReference(project: ProjectLocation, item: AttachmentReference): AttachmentReference {
  if (item.kind === 'conversation') return item;
  if ((item.kind !== 'file' && item.kind !== 'folder') || !item.path || item.data !== undefined) {
    throw new Error('client.cliGui.unsupportedContent');
  }
  const path = item.path.startsWith(PROJECT_PREFIX) ? item.path : projectKey(project.deviceId, item.path);
  projectRelative(project, path);
  return { ...item, path };
}

/** Qualify before enqueueing. A delayed send cannot resolve a bare filename on a different computer. */
export function projectMessage(input: SendInput, key: string): SendInput {
  if (!key.startsWith(PROJECT_PREFIX)) return input;
  const project = projectLocation(key);
  if (!project) throw new Error(PROJECT_UNAVAILABLE);
  if (input.skills?.length) throw new Error('client.cliGui.unsupportedContent');
  return !input.attachments?.length ? input
    : { ...input, attachments: input.attachments.map(item => projectReference(project, item)) };
}
