import type { Language } from '../../localization/language';
import type { GitClient } from '../../remote-chat/gitTypes';
import type { GitExtensions } from '../../remote-chat/gitExtras/protocol';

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

export type Methods = GitMethods & DeviceActions & NonNullable<GitClient['checks']>;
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
}

export type GitReply = { type: 'reply'; id: number; data?: unknown; error?: string };
export type GitHostMessage = GitSettings | GitReply | { type: 'back' };
export type GitDocumentMessage = Call | { type: 'ready' | 'mounted' | 'closed' | 'hidden' };

export const MAX_MESSAGE = 8 * 1024 * 1024;

export function parseDocumentMessage(raw: string): GitDocumentMessage | undefined {
  if (raw.length > MAX_MESSAGE) return;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return; }
  if (!value || typeof value !== 'object' || !('type' in value)) return;
  if (value.type === 'ready' || value.type === 'mounted' || value.type === 'closed' || value.type === 'hidden') {
    return { type: value.type };
  }
  if (value.type === 'request' && 'id' in value && Number.isSafeInteger(value.id) && Number(value.id) > 0
    && 'method' in value && typeof value.method === 'string' && 'args' in value && Array.isArray(value.args)
    && value.args.length <= 4) return value as Call;
}
