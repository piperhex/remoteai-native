import type { Language } from '../../localization/language';
import type { GitClient } from '../../remote-chat/gitTypes';
import type { GitExtensions } from '../../remote-chat/gitExtras/protocol';
import { logOptions, type LogOptions } from '../timeline/logOptions';

type GitMethods = Pick<GitClient,
  'changes' | 'repository' | 'action' | 'history' | 'commitFiles' | 'diff' | 'commit'
  | 'settings' | 'generateMessage' | 'fileAction' | 'revision' | 'conflict' | 'resolveConflict' | 'continueIntegration'
> & GitExtensions;

export interface DeviceActions {
  copy: (text: string) => Promise<void>;
  savePatch: (text: string) => Promise<void>;
  loadPatch: () => Promise<string | null>;
  downloadPatch: (cwd: string, hash: string) => Promise<void>;
}

export type Methods = GitMethods & DeviceActions & Pick<NonNullable<GitClient['checks']>, 'snapshot' | 'run'>;
export type Method = keyof Methods;
export type Call = {
  [K in Method]: { type: 'request'; id: number; method: K; args: Parameters<Methods[K]> };
}[Method];

export interface GitSettings {
  type: 'settings';
  language: Language;
  mode: 'light' | 'dark';
  fontScale: number;
  safeArea?: { top: number; right: number; bottom: number; left: number };
  cwd: string;
  connected: boolean;
  active: boolean;
  checks: boolean;
  downloads: boolean;
  logOptions?: LogOptions;
}

export type GitReply = { type: 'reply'; id: number; data?: unknown; error?: string };
export type GitHostMessage = GitSettings | GitReply | { type: 'back' };
export type GitWatch = { type: 'watch'; id: number; input: Record<string, unknown> } | { type: 'unwatch'; id: number };
export type GitDocumentMessage = Call | GitWatch | { type: 'ready' | 'mounted' | 'closed' | 'hidden' }
  | { type: 'logOptions'; options: LogOptions };

export const MAX_MESSAGE = 8 * 1024 * 1024;

export function parseDocumentMessage(raw: string): GitDocumentMessage | undefined {
  if (raw.length > MAX_MESSAGE) return;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return; }
  if (!value || typeof value !== 'object' || !('type' in value)) return;
  if (value.type === 'logOptions' && 'options' in value && value.options
    && typeof value.options === 'object' && !Array.isArray(value.options)) {
    return { type: 'logOptions', options: logOptions(value.options) };
  }
  if (value.type === 'ready' || value.type === 'mounted' || value.type === 'closed' || value.type === 'hidden') {
    return { type: value.type };
  }
  if (!('id' in value) || !Number.isSafeInteger(value.id) || Number(value.id) <= 0) return;
  if (value.type === 'unwatch') return { type: 'unwatch', id: Number(value.id) };
  if (value.type === 'watch' && 'input' in value && !!value.input
    && typeof value.input === 'object' && !Array.isArray(value.input)) return value as GitWatch;
  if (value.type === 'request'
    && 'method' in value && typeof value.method === 'string' && 'args' in value && Array.isArray(value.args)
    && value.args.length <= 4) return value as Call;
}
