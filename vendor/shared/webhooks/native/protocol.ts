import type { Language } from '../../localization/language';
import type { MessageKey } from '../../localization/messages';
import type { WebhookApi } from '../protocol';

export type Actions = WebhookApi & { copy: (value: string) => Promise<void> };
export type Request = {
  [K in keyof Actions]: { type: 'request'; id: number; method: K; args: Parameters<Actions[K]> }
}[keyof Actions];

export interface Settings {
  type: 'settings';
  language: Language;
  mode: 'light' | 'dark';
  fontScale: number;
  active: boolean;
}

export type Reply = { type: 'reply'; id: number; data?: unknown; error?: MessageKey };
export type HostMessage = Settings | Reply | { type: 'back' | 'changed' };
export type DocumentMessage = Request | { type: 'ready' | 'mounted' | 'close' }
  | { type: 'thread'; deviceId: string; threadId: string }
  | { type: 'visit'; url: string };
