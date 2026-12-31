import type { MessageKey, TranslationValues } from '@remoteai/i18n';
import { projectDisplayPath } from '../../chat/projectPaths';
import { entryNameError } from '../../project-browser/entryActions';
import type { ProjectPickerProps } from '../projectDirectories';
import type { GitAccount, GitConnection, GitProgress, GitProjectTask, Hosting } from './project';
import { validRemoteUrl, type SyncClient } from './sync';

export interface GitProjectProps extends ProjectPickerProps {
  sync?: SyncClient;
  connected?: boolean;
  onBusyChange?: (busy: boolean) => void;
}

export type Source = 'url' | Hosting;
export type LoginMethod = 'system' | 'explicit';
export interface GitForm {
  mode: 'init' | 'clone';
  source: Source;
  server: string;
  token: string;
  account?: GitAccount;
  url: string;
  method: LoginMethod;
  username: string;
  secret: string;
  keyPath: string;
  remember: boolean;
  branch: string;
  shallow: boolean;
  depth: string;
  recursive: boolean;
}

export const defaultServer = { github: 'https://github.com', gitlab: 'https://gitlab.com' };
export const deviceUrl = 'https://github.com/login/device';
export const clearLogin = { method: 'system', username: '', secret: '', keyPath: '', remember: false } as const;

export function toggleLogin(form: GitForm): Partial<GitForm> {
  return {
    ...clearLogin, method: form.method === 'system' ? 'explicit' : 'system',
    username: hostOf(form.url) === 'github.com' ? 'x-access-token' : '',
  };
}

export function initialForm(): GitForm {
  return {
    ...clearLogin, mode: 'clone', source: 'url', server: '', token: '', url: '', branch: 'main',
    shallow: false, depth: '1', recursive: false,
  };
}

export function projectParent(input: string) {
  const path = projectDisplayPath(input).replace(/[\\/]+$/, '');
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  if (cut < 0) return '';
  if (!cut || (cut === 2 && path[1] === ':')) return path.slice(0, cut + 1);
  return path.slice(0, cut);
}

export function suggestedFolder(base: string, raw: string) {
  if (!base || !validRemoteUrl(raw)) return '';
  const name = raw.trim().replace(/\/+$/, '').split(/[/:]/).at(-1)?.replace(/\.git$/i, '') ?? '';
  try {
    const decoded = decodeURIComponent(name);
    if (!decoded || entryNameError(decoded) || decoded.toLowerCase() === '.git') return '';
    return base.replace(/[\\/]+$/, '') + (base.includes('\\') ? '\\' : '/') + decoded;
  } catch { return ''; }
}

export function hostOf(raw: string) {
  const url = raw.trim();
  if (!validRemoteUrl(url)) return '';
  return url.includes('://') ? new URL(url).host : url.split('@')[1]?.split(':')[0] ?? '';
}

export function serverUrl(server: string) {
  const raw = server.trim().replace(/\/+$/, '');
  if (!raw.startsWith('https://') || /[\\@?#\s]/.test(raw)) return '';
  try { return new URL(raw).href.replace(/\/+$/, ''); } catch { return ''; }
}

export function tokenPage(source: Source, server: string) {
  const url = serverUrl(server);
  if (!url || source === 'url') return '';
  return url + (source === 'github' ? '/settings/tokens/new' : '/-/user_settings/personal_access_tokens');
}

export function connection(form: GitForm): GitConnection | undefined {
  const url = form.url.trim();
  if (!validRemoteUrl(url)) return;
  if (form.account) {
    if (!form.account.items.some(item => item.url === url)) return;
    return { url, identity: { method: 'account', session: form.account.session } };
  }
  if (form.method === 'system') return { url, identity: { method: 'system' } };
  if (!url.startsWith('https://')) {
    return { url, identity: { method: 'ssh', keyPath: form.keyPath.trim(), passphrase: form.secret } };
  }
  const username = form.username.trim();
  if (!username || !form.secret || username.includes(':')) return;
  return { url, identity: { method: 'https', username, secret: form.secret } };
}

export function createTask(form: GitForm): GitProjectTask | undefined {
  const branch = form.branch.trim();
  if (form.mode === 'init') return branch ? { kind: 'init', branch } : undefined;
  const input = connection(form);
  if (!input) return;
  const depth = Number(form.depth);
  if (form.shallow && (!Number.isInteger(depth) || depth < 1 || depth > 1_000_000)) return;
  return { kind: 'clone', connection: input, remember: form.remember, recursive: form.recursive,
    ...(form.shallow && { depth }) };
}

export type GitText = (key: MessageKey, values?: TranslationValues) => string;
export function progressText(t: GitText, progress: GitProgress, kind?: GitProjectTask['kind']) {
  const percent = progress.percent ?? 0;
  switch (progress.phase) {
    case 'receiving': return t('client.gitProject.receiving', { percent });
    case 'resolving': return t('client.gitProject.resolving', { percent });
    case 'checkout': return t('client.gitProject.checkout', { percent });
    case 'submodules': return t('client.gitProject.submodules');
    default:
      if (kind === 'init') return t('client.gitProject.creating');
      return t(kind === 'clone' ? 'client.gitProject.cloning' : 'client.gitProject.working');
  }
}
