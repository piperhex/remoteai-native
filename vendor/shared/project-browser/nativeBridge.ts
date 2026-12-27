import { toByteArray } from 'base64-js';
import { PROJECT_SEARCH_QUERY_LIMIT, type ProjectBrowserClient } from './protocol';
import type { DocumentsSnapshot } from './documents';
import { withinPath, type BrowserHost, type EntryAction } from './entryActions';
import { validFileSelection } from './fileSelection';
import { fileHistoryRequest } from './fileHistoryBridge';
import { displayText } from '../localization/messages';
import { windowRequest } from './windowRequest';
import { validCellEdits } from './workbook';
import { projectSaveError, projectWorkbookLimit } from './fileTransfer';
import { filePreviewKind } from '../file-preview/kinds';
import { readNativeBinaryPreview } from './nativePdfPreview';
import { isPresentation, maxPresentationBytes, officeFormat, type OfficeScriptFormat }
  from '../file-preview/office/format';
import { checkPresentationCopy } from '../presentation/files';

function entryAction(target: Record<string, unknown>): EntryAction {
  if (target.action === 'delete') return { action: 'delete' };
  if (['createFile', 'createFolder', 'rename'].includes(String(target.action))
    && typeof target.name === 'string' && target.name.length <= 255) {
    return { action: target.action as 'createFile' | 'createFolder' | 'rename', name: target.name };
  }
  if ((target.action === 'copy' || target.action === 'move') && typeof target.directory === 'string'
    && target.directory.length <= 4096) return { action: target.action, directory: target.directory };
  throw new Error('操作未完成，请重试。');
}

export interface BrowserSettings {
  type: 'settings'; cwd: string; connected: boolean; labels: Record<string, string>; theme: Record<string, string>;
  language?: import('@remoteai/i18n').EnabledLanguage;
  themeMode?: import('../theme/mode').ThemeMode;
  fontScale?: number;
  autoSaveDelay?: number; snapshot?: DocumentsSnapshot; initialPresentation?: string;
  scripts?: import('./nativeScripts').NativeScriptState;
  capabilities?: Pick<BrowserHost, 'entryActions' | 'downloadDirectory'> & {
    reference: boolean; quoteSelection: boolean; blame?: boolean; canDownload?: boolean;
  };
  ssh?: { path: string; hidden: boolean; busy: boolean; revision: number };
  pdfPreview?: { policy: import('../chat/chatPolicy').ChatPolicy;
    mode: import('../remote-chat/protocol').ConnectionMode };
}
export interface BrowserReply { type: 'reply'; id: number; data?: unknown; error?: string }
export type BrowserHostMessage = BrowserSettings | BrowserReply | { type: 'close' }
  | { type: 'openPresentation'; path: string }
  | { type: 'snapshotAck'; id: number };

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function validPresentation(data: unknown): data is string {
  return typeof data === 'string' && data.startsWith('UEsDB') && data.length % 4 === 0
    && data.length <= Math.ceil(maxPresentationBytes / 3) * 4
    && !/[^A-Za-z0-9+/=]/.test(data) && !/=[^=]|===/.test(data);
}

async function referenceEntry(target: Record<string, unknown>, path: string, host: BrowserHost) {
  if (!host.reference || typeof target.directory !== 'boolean' || typeof target.name !== 'string'
    || !target.name.trim() || target.name.length > 255 || /[\0\r\n]/.test(target.name)) {
    throw new Error('操作未完成，请重试。');
  }
  await host.reference({ path, name: target.name, directory: target.directory });
}

/** The embedded viewer can only access the project selected by its native host. */
export async function handleBrowserRequest(raw: string, options: {
  client: ProjectBrowserClient; cwd: string; connected: boolean; host?: BrowserHost; signal?: AbortSignal;
  officeScript?: (format: OfficeScriptFormat) => Promise<string>;
  savePresentationCopy?: (name: string, bytes: Uint8Array) => Promise<boolean>;
  workbookScript?: () => Promise<string>;
}): Promise<BrowserReply | null> {
  let message: Record<string, unknown>;
  try { message = object(JSON.parse(raw)); } catch { return null; }
  if (message.type !== 'request' || !Number.isSafeInteger(message.id)) return null;
  const id = message.id as number;
  try {
    // A restored draft must remain viewable offline. This is a bundled asset with no caller-selected path.
    if (message.action === 'workbookScript' && options.workbookScript) {
      return { type: 'reply', id, data: await options.workbookScript() };
    }
    const target = object(message.body);
    if (message.action === 'officeScript' && options.officeScript
      && (target.format === 'docx' || target.format === 'pptx' || target.format === 'presentation')) {
      return { type: 'reply', id, data: await options.officeScript(target.format) };
    }
    if (message.action === 'savePresentationCopy') {
      const { name, presentationData } = target;
      if (!options.savePresentationCopy || typeof name !== 'string' || name.length > 255 || !isPresentation(name)
        || /[\\/\0\r\n:]/.test(name) || !validPresentation(presentationData)) throw new Error(projectSaveError);
      const bytes = toByteArray(presentationData);
      checkPresentationCopy(bytes);
      return { type: 'reply', id, data: await options.savePresentationCopy(name, bytes) };
    }
    if (!options.connected) throw new Error('连接已断开，重新连接后即可继续。');
    if (message.action === 'list' && (target.directory === undefined || typeof target.directory === 'string')) {
      if (target.query !== undefined && (typeof target.query !== 'string'
        || target.query.length > PROJECT_SEARCH_QUERY_LIMIT || target.query.includes('\0'))) {
        throw new Error('文件搜索失败，请重试。');
      }
      return { type: 'reply', id, data: await options.client.list(options.cwd,
        target.directory as string | undefined, target.query as string | undefined) };
    }
    if (typeof target.path !== 'string' || target.path.length > 4096) throw new Error('文件暂时无法读取，请重试。');
    const file = { cwd: options.cwd, path: target.path };
    if (isPresentation(file.path) && (!withinPath(file.path, file.cwd)
      || file.path.replace(/\\/g, '/').split('/').includes('..'))) throw new Error('client.filePreview.unavailable');
    if (message.action === 'previewPdf' || message.action === 'previewOffice') {
      const pdf = message.action === 'previewPdf';
      if (!withinPath(file.path, options.cwd) || file.path.replace(/\\/g, '/').split('/').includes('..')
        || (pdf ? filePreviewKind(file.path) !== 'pdf' : !officeFormat(file.path)) || typeof target.token !== 'string'
        || !/^[a-z\d-]{36}$/i.test(target.token)) throw new Error('client.filePreview.unavailable');
      return { type: 'reply', id, data: await readNativeBinaryPreview({ ...options, ...file, pdf, token: target.token,
        signal: options.signal ?? new AbortController().signal }) };
    }
    if (message.action === 'fileHistory') {
      const query = fileHistoryRequest(options.cwd, target);
      if (!query || !options.client.timeline) throw new Error('client.gitTimeline.unavailable');
      return { type: 'reply', id, data: await options.client.timeline(options.cwd, query) };
    }
    if (message.action === 'blame') {
      if (!options.client.blame || typeof target.revision !== 'string' || !target.revision
        || target.revision.length > 256 || !withinPath(file.path, options.cwd)
        || file.path.replace(/\\/g, '/').split('/').includes('..')) {
        throw new Error(displayText('client.gitBlame.unavailable'));
      }
      const page = windowRequest(target.window);
      if (page && (page.cancel || page.open || page.offset === undefined || page.end === undefined
        || page.offset > page.end)) throw new Error(displayText('client.gitBlame.unavailable'));
      return { type: 'reply', id, data: await options.client.blame({
        ...file, revision: target.revision, ...(page && { window: page }),
      }) };
    }
    if (message.action === 'mutate') {
      return { type: 'reply', id, data: await options.client.mutate({ ...file, ...entryAction(target) }) };
    }
    if (['copyPath', 'download', 'reference', 'quoteSelection'].includes(String(message.action))) {
      if (!options.host || !withinPath(file.path, options.cwd)
        || file.path.replace(/\\/g, '/').split('/').includes('..')) throw new Error('操作未完成，请重试。');
      if (message.action === 'quoteSelection') {
        if (!options.host.quoteSelection || !validFileSelection(target)) throw new Error('操作未完成，请重试。');
        const { path, start, end, text } = target;
        await options.host.quoteSelection({ path, start, end, text });
        return { type: 'reply', id };
      }
      if (message.action === 'reference') {
        await referenceEntry(target, file.path, options.host);
        return { type: 'reply', id };
      }
      const data = message.action === 'copyPath' ? await options.host.copyPath(file.path)
        : await options.host.download?.(file);
      return { type: 'reply', id, data };
    }
    const window = windowRequest(target.window);
    const readTarget = { ...file, ...(window ? { window } : {}) };
    if (message.action === 'release') {
      await options.client.release?.(readTarget);
      return { type: 'reply', id };
    }
    if (message.action === 'read') return { type: 'reply', id, data: await options.client.read(readTarget) };
    if (message.action === 'save' && (target.presentationData !== undefined || isPresentation(file.path))) {
      if (!options.client.savePresentation || !validPresentation(target.presentationData)
        || typeof target.revision !== 'string' || !/^[a-f0-9]{64}$/.test(target.revision)
        || window || !/\.pptx$/i.test(file.path) || target.text !== undefined
        || target.workbookData !== undefined || target.edits !== undefined) throw new Error(projectSaveError);
      return { type: 'reply', id, data: await options.client.savePresentation({
        ...file, revision: target.revision, presentationData: target.presentationData }) };
    }
    if (message.action === 'save' && target.workbookData !== undefined) {
      if (!options.client.saveWorkbook || typeof target.workbookData !== 'string'
        || !target.workbookData.startsWith('UEsDB') || target.workbookData.length % 4 !== 0
        || target.workbookData.length > Math.ceil(projectWorkbookLimit / 3) * 4
        || typeof target.revision !== 'string' || !/^[a-f0-9]{64}$/.test(target.revision)
        || window || !/\.xlsx$/i.test(file.path) || !withinPath(file.path, file.cwd)
        || file.path.replace(/\\/g, '/').split('/').includes('..')) {
        throw new Error(projectSaveError);
      }
      return { type: 'reply', id, data: await options.client.saveWorkbook({
        ...file, revision: target.revision, workbookData: target.workbookData }) };
    }
    if (message.action === 'save' && target.edits !== undefined) {
      if (!options.client.saveCells || !validCellEdits(target.edits) || typeof target.revision !== 'string'
        || !/\.xlsx$/i.test(file.path) || !withinPath(file.path, file.cwd)
        || file.path.replace(/\\/g, '/').split('/').includes('..')) {
        throw new Error('client.projectBrowser.unableToSaveCheckThatTheFileIsWritableAnd');
      }
      return { type: 'reply', id, data: await options.client.saveCells({
        ...file, revision: target.revision, edits: target.edits }) };
    }
    if (message.action !== 'save' || typeof target.text !== 'string'
      || typeof target.revision !== 'string') throw new Error('未能保存文件，请确认文件可写后重试。');
    return { type: 'reply', id,
      data: await options.client.save({ ...readTarget, text: target.text, revision: target.revision }) };
  } catch (error) {
    return { type: 'reply', id,
      error: typeof error === 'string' ? error : error instanceof Error ? error.message : '文件暂时无法读取，请重试。' };
  }
}
