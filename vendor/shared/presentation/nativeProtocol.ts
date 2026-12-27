import type { Language } from '../localization/language';
import type { ThemeMode } from '../theme/mode';

// Use a multiple of three to keep all non-final chunks free of Base64 padding.
export const presentationChunkBytes = 192 * 1024;

export type PresentationTransferRequest =
  | { type: 'initial' | 'script' }
  | { type: 'read'; offset: number }
  | { type: 'write' | 'store'; offset: number; data: string; size: number; name: string };

export interface PresentationSettings {
  type: 'settings';
  token: string;
  active: boolean;
  library: boolean;
  assistantOpen?: boolean;
  language: Language;
  mode: ThemeMode;
  fontScale: number;
  theme: Record<string, string>;
}

export type PresentationReply = { type: 'reply'; id: number; data?: unknown; error?: string };
export type PresentationHostMessage = PresentationSettings | PresentationReply | { type: 'back' }
  | { type: 'flush'; id: number };
