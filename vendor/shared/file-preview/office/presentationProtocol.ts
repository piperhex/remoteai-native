import { isPresentationCopy } from './format';

export interface PresentationSettings {
  language: string;
  dark: boolean;
  fontScale: number;
  accent: string;
  muted: string;
}

export interface OpenPresentationFrame {
  type: 'open-presentation';
  name: string;
  file: ArrayBuffer | null;
  slide: number;
  settings: PresentationSettings;
}

export type PresentationCommand =
  | { type: 'settings'; settings: PresentationSettings }
  | { type: 'snapshot'; id: number }
  | { type: 'saved'; revision: number }
  | { type: 'undo' | 'redo' | 'previous' | 'next' };

export interface PresentationSnapshot {
  revision: number;
  content: Uint8Array;
  keepOriginal: boolean;
}

export type PresentationEvent =
  | { type: 'opening' | 'failed' | 'save' }
  | { type: 'slides'; page: number; count: number }
  | { type: 'loaded' | 'changed'; undo: boolean; redo: boolean }
  | { type: 'snapshotError'; id: number }
  | ({ type: 'snapshot'; id: number } & PresentationSnapshot);

/** No path or storage authority is ever accepted from a document frame. */
export function isPresentationEvent(input: unknown): input is PresentationEvent {
  if (!input || typeof input !== 'object' || !('type' in input)) return false;
  const value = input as Record<string, unknown>;
  switch (value.type) {
    case 'opening': case 'failed': case 'save': return true;
    case 'slides': return Number.isSafeInteger(value.page) && Number.isSafeInteger(value.count)
      && Number(value.page) > 0 && Number(value.page) <= Number(value.count);
    case 'loaded': case 'changed': return typeof value.undo === 'boolean' && typeof value.redo === 'boolean';
    case 'snapshotError': return Number.isSafeInteger(value.id);
    case 'snapshot': {
      const bytes = value.content;
      return Number.isSafeInteger(value.id) && Number.isSafeInteger(value.revision) && Number(value.revision) > 0
        && typeof value.keepOriginal === 'boolean' && bytes instanceof Uint8Array && isPresentationCopy(bytes);
    }
    default: return false;
  }
}
