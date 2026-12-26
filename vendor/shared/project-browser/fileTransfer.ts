import { fromByteArray, toByteArray } from 'base64-js';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { isPackage } from '../workbooks/model';
import { maxPresentationBytes } from '../file-preview/office/format';
import { projectRequestToken } from './requestToken';
import { PROJECT_FILE_CHUNK_BYTES, type ProjectBrowserRequest, type ProjectDocument,
  type ProjectFileSave, type ProjectFileRead, type ProjectWorkbookSave, type ProjectPresentationSave,
} from './protocol';

type Request = <T>(request: ProjectBrowserRequest) => Promise<T>;
type PackageReply = ProjectDocument & { workbookPackage?: boolean; presentationPackage?: boolean; data?: string };
type PackageSave = ProjectWorkbookSave | ProjectPresentationSave;
export const projectWorkbookLimit = 32 * 1024 * 1024;
export const projectSaveError = 'client.projectBrowser.unableToSaveCheckThatTheFileIsWritableAnd';
const saveFailed = () => new Error(projectSaveError);
const formats = {
  workbook: { extension: /\.xlsx$/i, limit: projectWorkbookLimit, invalid: 'client.workbooks.importFailed' },
  presentation: { extension: /\.pptx$/i, limit: maxPresentationBytes, invalid: 'client.filePreview.unavailable' },
};

/** A file may be replaced between range reads. Only mount the exact package inspected by the host. */
async function readPackage(request: Request, target: ProjectFileRead, reply: PackageReply, signal?: AbortSignal) {
  const { data, workbookPackage, presentationPackage, ...document } = reply;
  const kind = presentationPackage ? 'presentation' : 'workbook';
  const { extension, limit, invalid } = formats[kind];
  const { size, revision } = document;
  if (document.kind !== kind || (workbookPackage && presentationPackage)
    || !extension.test(target.path) || !extension.test(document.path)
    || !Number.isSafeInteger(size) || size < 4 || size > limit) throw new Error(invalid);
  const bytes = new Uint8Array(size);
  for (let offset = 0; offset < size; offset += PROJECT_FILE_CHUNK_BYTES) {
    const length = Math.min(PROJECT_FILE_CHUNK_BYTES, size - offset);
    const block = offset === 0 ? data : (await request<{ data: string }>({ operation: 'projectFileRead',
      cwd: target.cwd, path: target.path, chunk: { offset, length } })).data;
    signal?.throwIfAborted();
    if (!block || block.length !== Math.ceil(length / 3) * 4) throw new Error(invalid);
    const part = toByteArray(block);
    if (part.length !== length) throw new Error(invalid);
    bytes.set(part, offset);
  }
  if (bytesToHex(sha256(bytes)) !== revision) {
    throw new Error('client.projectBrowser.thisFileChangedElsewhereCopyYourEditsBeforeReloadingIt');
  }
  if (!isPackage(bytes)) throw new Error(invalid);
  const encoded = size <= PROJECT_FILE_CHUNK_BYTES ? data : fromByteArray(bytes);
  return { ...document, ...(presentationPackage ? { presentationData: encoded } : { workbookData: encoded }) };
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
    const document = await request<PackageReply>({ operation: 'projectFileRead', ...target, window,
      ...(formats.workbook.extension.test(target.path) ? { workbook: true, workbookPackage: true } : {}),
      ...(formats.presentation.extension.test(target.path) ? { presentationPackage: true } : {}) });
    if (signal?.aborted) { await release(); signal.throwIfAborted(); }
    if (document.workbookPackage || document.presentationPackage) {
      return await readPackage(request, target, document, signal);
    }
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

function* packageChunks(bytes: Uint8Array) {
  for (let start = 0; start < bytes.length; start += PROJECT_FILE_CHUNK_BYTES) {
    yield bytes.subarray(start, start + PROJECT_FILE_CHUNK_BYTES);
  }
}

export async function saveProjectPackage(request: Request, target: PackageSave): Promise<ProjectDocument> {
  const kind = 'presentationData' in target ? 'presentation' : 'workbook';
  const data = 'presentationData' in target ? target.presentationData : target.workbookData;
  const { extension, limit } = formats[kind];
  if (!extension.test(target.path) || data.length > Math.ceil(limit / 3) * 4
    || !/^[a-f0-9]{64}$/.test(target.revision)) {
    throw saveFailed();
  }
  const bytes = toByteArray(data);
  if (!isPackage(bytes) || bytes.length > limit) throw saveFailed();
  const reply = await upload(request, target, packageChunks(bytes), bytes.length);
  if (reply.kind !== kind || reply.size !== bytes.length || reply.revision !== bytesToHex(sha256(bytes))) {
    throw saveFailed();
  }
  // Only the acknowledgement has to cross back through the native bridge.
  return { kind: reply.kind, path: reply.path, revision: reply.revision, size: reply.size, readOnly: reply.readOnly };
}

function uploadFormat(target: ProjectFileSave | PackageSave) {
  if ('workbookData' in target) return { workbook: true };
  if ('presentationData' in target) return { presentation: true };
  return {};
}

async function upload(request: Request, target: ProjectFileSave | PackageSave,
  chunks: Iterable<Uint8Array>, size: number) {
  const token = projectRequestToken();
  const format = uploadFormat(target);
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
