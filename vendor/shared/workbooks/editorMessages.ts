import { localeForLanguage, type Language } from '../localization/language';
import { displayText as t } from '../localization/messages';
import { maxWorkbookBytes } from './model';
import { formulaNames, workbookActions, type EditorPreferences, type EditorEvent, type EditorLabel } from './protocol';

export function preferences(language: Language, mobile: boolean, dark: boolean, scale: number): EditorPreferences {
  const labels = {} as Record<EditorLabel, string>;
  const keys = [...workbookActions, 'more', 'file', 'undo', 'redo', 'saved', 'saving', 'opening', 'menu',
    'preview'] as const;
  for (const id of keys) {
    labels[id] = t('client.workbooks.' + id, undefined, language);
  }
  const functions = Object.fromEntries(formulaNames.map(name =>
    [name, t('client.workbooks.function.' + name, undefined, language)]));
  return { locale: localeForLanguage(language), mobile, dark, scale, labels, functions };
}

function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Validate the opaque frame/WebView boundary before acting on any message. */
export function editorEvent(data: unknown, decode?: (text: string) => Uint8Array): EditorEvent | undefined {
  if (!data || typeof data !== 'object' || !('type' in data)) return;
  if (data.type === 'ready') return { type: 'ready' };
  if (!('key' in data) || typeof data.key !== 'string') return;
  const { type, key } = data;
  if (type === 'dirty') return { type, key };
  if (type === 'draft' && 'editing' in data && typeof data.editing === 'boolean') {
    return { type, key, editing: data.editing };
  }
  if (type === 'action' && 'action' in data) {
    const action = workbookActions.find(item => item === data.action);
    if (action) return { type, key, action };
  }
  const request = 'request' in data ? data.request : undefined;
  if (request !== undefined && !natural(request)) return;
  if (type === 'failed' && 'reason' in data) {
    const { reason } = data;
    if (reason === 'importFailed' || reason === 'blocked' || reason === 'saveFailed') {
      return { type, key, request, reason };
    }
  }
  if (!('sheet' in data) || !natural(data.sheet)) return;
  const sheet = data.sheet;
  if (type === 'opened') return { type, key, sheet };
  if (type !== 'snapshot' || !('revision' in data) || !natural(data.revision)) return;
  let bytes = 'bytes' in data ? data.bytes : undefined;
  if (typeof bytes === 'string' && decode && bytes.length <= Math.ceil(maxWorkbookBytes / 3) * 4) {
    try { bytes = decode(bytes); } catch { return; }
  }
  if (bytes !== undefined && (!(bytes instanceof Uint8Array) || bytes.length > maxWorkbookBytes)) {
    return { type: 'failed', key, request, reason: 'saveFailed' };
  }
  return { type, key, request, sheet, revision: data.revision, bytes };
}
