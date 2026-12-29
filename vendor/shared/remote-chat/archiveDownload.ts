import { DownloadCancelled, DownloadValidationError, type FileInfo } from './fileDownload';
import type { DownloadOpen } from './downloads';
import type { WatchGuiTool } from './toolUpdates';

export interface ArchiveProgress {
  phase: 'scanning' | 'compressing' | 'finalizing';
  processedBytes: number; totalBytes: number; completedFiles: number; totalFiles: number;
}
export interface DownloadPreparationOptions {
  signal?: AbortSignal;
  progress?: (progress: ArchiveProgress) => void | Promise<void>;
}
export interface ArchivePreparation { preparationId: string; progress: ArchiveProgress; push?: boolean }
export interface ArchiveEvent extends ArchivePreparation { finished: boolean }
export type DownloadOpenRequest = DownloadOpen & { prepare?: boolean; preparationId?: string };
type Reply = FileInfo | ArchivePreparation;
interface Transport {
  open: (request: DownloadOpenRequest) => Promise<Reply>;
  close: (transferId: string, id: string) => Promise<unknown>;
  watch?: WatchGuiTool;
}

export function archivePercent(progress: ArchiveProgress) {
  if (progress.phase === 'scanning') return undefined;
  if (progress.phase === 'finalizing') return 100;
  const ratio = progress.totalBytes ? progress.processedBytes / progress.totalBytes
    : progress.totalFiles ? progress.completedFiles / progress.totalFiles : 1;
  return Math.min(100, Math.floor(ratio * 100));
}

export const archiveStatus = (progress: ArchiveProgress) => ({
  scanning: "client.downloads.countingFiles", compressing: "client.downloads.compressing", finalizing: "client.downloads.preparingDownload",
})[progress.phase];

function validatePreparation(reply: ArchivePreparation) {
  const progress = reply.progress;
  if (!/^[a-z\d-]{36}$/i.test(reply.preparationId) || !progress
    || !['scanning', 'compressing', 'finalizing'].includes(progress.phase)
    || [progress.processedBytes, progress.totalBytes, progress.completedFiles, progress.totalFiles]
      .some(value => !Number.isSafeInteger(value) || value < 0)
    || progress.processedBytes > progress.totalBytes || progress.completedFiles > progress.totalFiles) {
    throw new DownloadValidationError('下载进度无效，请重新下载。');
  }
}

function observe(watch: WatchGuiTool, transferId: string, initial: ArchivePreparation,
  { signal, progress }: DownloadPreparationOptions) {
  let close: (() => void) | undefined;
  let abort: (() => void) | undefined;
  let active = true;
  return new Promise<void>((resolve, reject) => {
    abort = () => reject(new DownloadCancelled());
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener('abort', abort, { once: true });
    let pending = Promise.resolve();
    let previous = JSON.stringify(initial.progress);
    const unavailable = () => reject(new Error('client.hostedStream.closed'));
    close = watch<ArchiveEvent>({
      operation: 'guiArchiveProgress', transferId, preparationId: initial.preparationId,
    }, frame => {
      pending = pending.then(async () => {
        if (!active) return;
        if (frame?.preparationId !== initial.preparationId || typeof frame.finished !== 'boolean') {
          throw new DownloadValidationError('client.hostedStream.closed');
        }
        validatePreparation(frame);
        const key = JSON.stringify(frame.progress);
        if (previous !== key) await progress?.(frame.progress);
        previous = key;
        if (frame.finished) resolve();
      });
      void pending.catch(reject);
    }, unavailable, unavailable);
  }).finally(() => {
    active = false;
    if (abort) signal?.removeEventListener('abort', abort);
    close?.();
  });
}

/** Abort promptly; a late reply still owns a handle that must be released. */
function request(transport: Transport, options: DownloadOpenRequest, signal?: AbortSignal): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DownloadCancelled());
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener('abort', abort, { once: true });
    transport.open(options).then(reply => {
      if (signal?.aborted) {
        void transport.close(options.transferId, 'preparationId' in reply ? reply.preparationId : reply.id)
          .catch(() => console.warn('Cancelled download preparation will expire.'));
      } else resolve(reply);
    }, reject).finally(() => signal?.removeEventListener('abort', abort));
  });
}

/** A pushed completion does not consume the file. Only the owner claims it, exactly once. */
export async function openPreparedDownload(
  transport: Transport, options: DownloadOpen, controls: DownloadPreparationOptions = {},
): Promise<FileInfo> {
  let preparationId: string | undefined;
  try {
    let reply = await request(transport, { ...options, prepare: !!transport.watch }, controls.signal);
    if ('preparationId' in reply) {
      preparationId = reply.preparationId;
      validatePreparation(reply);
      await controls.progress?.(reply.progress);
      if (reply.push && transport.watch) {
        await observe(transport.watch, options.transferId, reply, controls);
        reply = await request(transport, { ...options, preparationId }, controls.signal);
      } else {
        // A legacy host may have started a preparation without supporting subscriptions.
        // Release it before invoking its synchronous open path, with no recurring status requests.
        await transport.close(options.transferId, preparationId);
        preparationId = undefined;
        reply = await request(transport, { ...options, prepare: false }, controls.signal);
      }
      if ('preparationId' in reply) {
        preparationId = reply.preparationId;
        throw new DownloadValidationError('client.hostedStream.closed');
      }
    }
    return reply;
  } catch (error) {
    if (preparationId) void transport.close(options.transferId, preparationId)
      .catch(() => console.warn('Cancelled download preparation will expire.'));
    throw error;
  }
}
