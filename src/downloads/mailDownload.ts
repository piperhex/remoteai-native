import BlobUtil from 'react-native-blob-util';
import { MAIL_ATTACHMENT_LIMITS, mailAttachmentPath } from '../../vendor/shared/mailbox/attachments';
import { requireSecureMailServer } from '../../vendor/shared/mailbox/client';
import { authorizedRequest } from '../api/adminSession';
import { ApiError, NetworkApiError } from '../api/responseError';
import { assertCurrentSession, loadSession, onSessionChange } from '../api/sessionStore';
import { mailboxOwner } from '../mailbox/localCache';
import { DeviceNetworkError } from './networkRetry';
import type { DownloadTask } from './types';

const failure = 'client.mail.attachmentDownloadFailed';
type Options = { task: DownloadTask; directory: string; signal: AbortSignal; update: () => void };

async function receiveFile(url: string, init: RequestInit, path: string, { task, update }: Options) {
  requireSecureMailServer(url);
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, key) => { headers[key] = value; });
  const transfer = BlobUtil.config({ path, overwrite: true, followRedirect: false }).fetch('GET', url, headers);
  let oversized = false;
  const cancel = () => { transfer.cancel(); };
  init.signal?.addEventListener('abort', cancel, { once: true });
  if (init.signal?.aborted) cancel();
  try {
    const response = await transfer.progress({ interval: 250 }, (current, total) => {
      if (Number(current) > MAIL_ATTACHMENT_LIMITS.downloadBytes || Number(total) > MAIL_ATTACHMENT_LIMITS.downloadBytes) {
        oversized = true; cancel(); return;
      }
      if (init.signal?.aborted) return;
      task.received = Number(current); if (Number(total) > 0) task.size = Number(total);
      update();
    });
    const info = response.info();
    return new Response(null, { status: info.status, headers: info.headers });
  } finally {
    init.signal?.removeEventListener('abort', cancel);
    if (oversized) throw new ApiError(failure, 413);
  }
}

export async function transferMailDownload(options: Options) {
  const { task, directory, signal, update } = options;
  const mail = task.mail;
  const session = await loadSession();
  if (!mail || !session || mailboxOwner(session) !== mail.owner || signal.aborted) throw new Error(failure);
  requireSecureMailServer(session.baseUrl);
  const path = mailAttachmentPath({ accountId: mail.accountId, folderId: mail.folderId, id: mail.messageId }, mail.partId);
  const { fs } = BlobUtil;
  const partial = directory + '/.partial';
  const abort = new AbortController();
  const cancel = () => abort.abort();
  signal.addEventListener('abort', cancel, { once: true });
  const unsubscribe = onSessionChange(cancel);
  try {
    if (!await fs.exists(directory)) await fs.mkdir(directory);
    Object.assign(task, { status: 'downloading', received: 0, message: '' });
    update();
    const result = await authorizedRequest(session, path, { method: 'GET', signal: abort.signal, timeoutMs: 120_000 },
      (url, init) => receiveFile(String(url), init ?? {}, partial, options));
    if (result.status === 408 || result.status === 429 || result.status >= 500) throw new DeviceNetworkError(failure);
    const type = result.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (result.status !== 200 || type !== 'application/octet-stream'
      || result.headers.has('content-range') || abort.signal.aborted) throw new Error(failure);
    const size = Number((await fs.stat(partial)).size);
    const length = result.headers.get('content-length');
    if (size > MAIL_ATTACHMENT_LIMITS.downloadBytes || (length !== null && size !== Number(length))) throw new Error(failure);
    assertCurrentSession(session);
    const destination = directory + '/' + task.name;
    await fs.mv(partial, destination);
    if (abort.signal.aborted) { await fs.unlink(destination); throw new Error(failure); }
    Object.assign(task, { status: 'completed', size, received: size, completedAt: Date.now(),
      uri: 'file://' + encodeURI(destination).replaceAll('#', '%23').replaceAll('?', '%3F') });
  } catch (error) {
    if (!abort.signal.aborted && (error instanceof NetworkApiError || (error instanceof Error && error.name === 'TimeoutError'))) {
      throw new DeviceNetworkError(failure, { cause: error });
    }
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel); unsubscribe();
    if (await fs.exists(partial)) await fs.unlink(partial);
  }
}
