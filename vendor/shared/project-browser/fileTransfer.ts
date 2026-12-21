import { fromByteArray, toByteArray } from 'base64-js';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { isPackage } from '../workbooks/model';
import { projectRequestToken } from './requestToken';
import { PROJECT_FILE_CHUNK_BYTES, type ProjectBrowserRequest, type ProjectDocument,
  type ProjectFileSave, type ProjectFileRead, type ProjectWorkbookSave } from './protocol';

type Request = <T>(request: ProjectBrowserRequest) => Promise<T>;
type WorkbookReply = ProjectDocument & { workbookPackage?: boolean; data?: string };
export const projectWorkbookLimit = 32 * 1024 * 1024;
export const projectSaveError = 'client.projectBrowser.unableToSaveCheckThatTheFileIsWritableAnd';
const invalidWorkbook = () => new Error('client.workbooks.importFailed');
const saveFailed = () => new Error(projectSaveError);

/** A file may be replaced between range reads. Only mount the exact package inspected by the host. */
async function readWorkbook(request: Request, target: ProjectFileRead, reply: WorkbookReply, signal?: AbortSignal) {
  const { data, workbookPackage, ...document } = reply;
  const { size, revision } = document;
  if (document.kind !== 'workbook' || !workbookPackage || !/\.xlsx$/i.test(target.path)
    || !Number.isSafeInteger(size) || size < 4 || size > projectWorkbookLimit) throw invalidWorkbook();
  const bytes = new Uint8Array(size);
  for (let offset = 0; offset < size; offset += PROJECT_FILE_CHUNK_BYTES) {
    const length = Math.min(PROJECT_FILE_CHUNK_BYTES, size - offset);
    const block = offset === 0 ? data : (await request<{ data: string }>({ operation: 'projectFileRead',
      cwd: target.cwd, path: target.path, chunk: { offset, length } })).data;
    signal?.throwIfAborted();
    if (!block || block.length !== Math.ceil(length / 3) * 4) throw invalidWorkbook();
    const part = toByteArray(block);
    if (part.length !== length) throw invalidWorkbook();
    bytes.set(part, offset);
  }
  if (bytesToHex(sha256(bytes)) !== revision) {
    throw new Error('client.projectBrowser.thisFileChangedElsewhereCopyYourEditsBeforeReloadingIt');
  }
  if (!isPackage(bytes)) throw invalidWorkbook();
  return { ...document, workbookData: size <= PROJECT_FILE_CHUNK_BYTES ? data : fromByteArray(bytes) };
}

/** New hosts return a bounded text window; older hosts require an update for large files. */
export async function readProjectDocument(request: Request, target: ProjectFileRead,
  signal?: AbortSignal, boundDraft = true): Promise<ProjectDocument> {
  const window = target.window ?? { token: projectRequestToken(), open: true };
  const release = () => request({ operation: 'projectFileRead', ...target,
    window: { token: window.token, cancel: true } }).catch(() => {
    console.warn('Project view cleanup deferred until session expiry');
  });
  const cancel = () => { void release(); };
  signal?.throwIfAborted();
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const document = await request<WorkbookReply>({ operation: 'projectFileRead', ...target, window,
      ...(/\.xlsx$/i.test(target.path) ? { workbook: true, workbookPackage: true } : {}) });
    if (signal?.aborted) { await release(); signal.throwIfAborted(); }
    if (document.workbookPackage) return await readWorkbook(request, target, document, signal);
    if (document.chunked) throw new Error('client.projectBrowser.windowHostUpdate');
    return { ...document, bounded: document.bounded ?? boundDraft };
  } finally { signal?.removeEventListener('abort', cancel); }
}

/** Encode bounded packets even when a legacy caller supplies an existing large draft. */
function* encodedChunks(text: string) {
  const characters = PROJECT_FILE_CHUNK_BYTES / 4;
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + characters);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    yield utf8ToBytes(text.slice(start, end));
    start = end;
  }
}

/** The host stages chunks and atomically replaces the file after checking its original revision. */
export async function saveProjectDocument(request: Request, target: ProjectFileSave): Promise<ProjectDocument> {
  let size = 0;
  for (const bytes of encodedChunks(target.text)) size += bytes.length;
  if (target.window || size <= PROJECT_FILE_CHUNK_BYTES) {
    if (target.window && size > PROJECT_FILE_CHUNK_BYTES) throw new Error('client.projectBrowser.windowEditLimit');
    return { ...await request<ProjectDocument>({ operation: 'projectFileWrite', ...target }), bounded: true };
  }
  const reply = await upload(request, target, encodedChunks(target.text), size);
  return { ...reply, text: target.text, chunked: undefined };
}

function* workbookChunks(bytes: Uint8Array) {
  for (let start = 0; start < bytes.length; start += PROJECT_FILE_CHUNK_BYTES) {
    yield bytes.subarray(start, start + PROJECT_FILE_CHUNK_BYTES);
  }
}

export async function saveProjectWorkbook(request: Request, target: ProjectWorkbookSave): Promise<ProjectDocument> {
  if (!/\.xlsx$/i.test(target.path) || target.workbookData.length > Math.ceil(projectWorkbookLimit / 3) * 4) {
    throw saveFailed();
  }
  const bytes = toByteArray(target.workbookData);
  if (!isPackage(bytes) || bytes.length > projectWorkbookLimit) throw saveFailed();
  const reply = await upload(request, target, workbookChunks(bytes), bytes.length);
  if (reply.kind !== 'workbook' || reply.size !== bytes.length || reply.revision !== bytesToHex(sha256(bytes))) {
    throw saveFailed();
  }
  // Only the acknowledgement has to cross back through the native bridge.
  return { kind: reply.kind, path: reply.path, revision: reply.revision, size: reply.size, readOnly: reply.readOnly };
}

async function upload(request: Request, target: ProjectFileSave | ProjectWorkbookSave,
  chunks: Iterable<Uint8Array>, size: number) {
  const token = projectRequestToken();
  const format = 'workbookData' in target ? { workbook: true } : {};
  const base = { operation: 'projectFileWrite' as const, cwd: target.cwd, path: target.path, revision: target.revision };
  let finished = false;
  let offset = 0;
  try {
    for (const bytes of chunks) {
      const finish = offset + bytes.length === size;
      const reply = await request<ProjectDocument>({ ...base, upload: {
        token, offset, size, data: fromByteArray(bytes), finish, ...format,
      } });
      if (finish) { finished = true; return reply; }
      offset += bytes.length;
    }
    throw saveFailed();
  } finally {
    if (!finished) await request({ ...base, upload: { token, offset: 0, size, data: '', cancel: true, ...format } })
      .catch(() => console.warn('Project upload cleanup deferred until session expiry'));
  }
}
