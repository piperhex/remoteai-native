import { CONNECTION_ERRORS } from '../connectionErrors';
import { BULK_OPERATION } from '../bulkControl';
import type { RpcRequest } from '../protocol';
import type { ChatRpc } from '../rpc';
import { hasUpload, uploadProgress, type UploadProgress } from '../uploadProgress';

type Upload = (progress: UploadProgress) => void;
export type InterruptBulk = (transferId: string, epoch: string) => void;
type Operation = { operation?: string; id?: string; action?: string; threadId?: string | null;
  epoch?: string; transferId?: string; preparationId?: string };

const OPENS = new Set(['guiResourceOpen', 'guiFilePreviewOpen', 'fileOpen', 'videoOpen',
  'previewOpen', 'downloadOpen']);
const CLOSES = new Set(['guiResourceClose', 'guiFilePreviewClose', 'fileClose', 'videoClose']);
const handleKey = (body: Operation) => JSON.stringify([body.operation, body.id, body.transferId, body.epoch]);

function uploadReporter(upload?: Upload) {
  let lastProgress = '';
  let highestFraction = 0;
  const report: import('../uploadProgress').TransferProgress = (fraction, items) => {
    if (fraction < highestFraction) return;
    highestFraction = fraction;
    const progress = uploadProgress(fraction);
    if (items) progress.items = items;
    const key = JSON.stringify(progress);
    if (key === lastProgress) return;
    lastProgress = key;
    upload?.(progress);
  };
  return report;
}

/** Independent request limits, callbacks and host resources for one user of a shared link. */
export class ClientRequests {
  private readonly lifetime = new AbortController();
  private readonly resources = new Map<string, Operation>();
  get signal() { return this.lifetime.signal; }

  constructor(readonly rpc: ChatRpc, private readonly control: ChatRpc, private readonly upload?: Upload) {}

  /** Detach this caller immediately while shared work can still complete for other consumers. */
  waitFor<T>(work: Promise<T>) {
    return new Promise<T>((resolve, reject) => {
      const abort = () => reject(new Error(CONNECTION_ERRORS.interrupted));
      if (this.signal.aborted) abort();
      else this.signal.addEventListener('abort', abort, { once: true });
      void work.then(resolve, reject).finally(() => this.signal.removeEventListener('abort', abort));
    });
  }

  request<T>(method: RpcRequest['method'], body?: unknown): Promise<T> {
    const input = method === 'request' ? body as Operation | undefined : undefined;
    if (input?.operation) {
      const desktop = input.operation === 'remoteDesktop';
      if (OPENS.has(input.operation) || desktop && input.action === 'open') return this.waitFor(this.open<T>(input));
      if (CLOSES.has(input.operation) || desktop && input.action === 'close') {
        return this.closeHandle<T>(input);
      }
      if (input.operation === BULK_OPERATION && input.action === 'open') return this.openBulk<T>(input);
      if (input.operation === BULK_OPERATION && input.action === 'cancel') return this.closeHandle<T>(input);
      if (input.operation === 'viewThread') this.trackView(input.threadId);
    }
    return this.rpc.request<T>(method, body, method === 'request' && hasUpload(body)
      ? uploadReporter(this.upload) : undefined);
  }

  private trackView(threadId?: string | null) {
    if (threadId) this.resources.set('view', { operation: 'viewThread', threadId: null });
    else this.resources.delete('view');
  }

  private openBulk<T>(input: Operation) {
    // The caller supplies the epoch before the host scans the file, so cancellation can interrupt preparation.
    const { transferId, epoch } = input;
    const cancel = { operation: BULK_OPERATION, action: 'cancel', transferId, epoch };
    const key = handleKey(cancel);
    this.resources.set(key, cancel);
    return this.rpc.request<T>('request', input).catch(error => {
      if (this.resources.get(key) === cancel) this.resources.delete(key);
      throw error;
    });
  }

  private closeHandle<T>(input: Operation) {
    this.resources.delete(handleKey(input));
    return this.waitFor(this.control.request<T>('request', input));
  }

  private async open<T>(body: Operation): Promise<T> {
    // An open can complete after a component unmounts. Keep its reply on the session control channel
    // so we can release the remote handle even when the component's own requests are already cancelled.
    const result = await this.control.request<T>('request', body);
    const cleanup = closeOperation(body, result);
    if (body.preparationId && body.operation === 'downloadOpen') {
      this.resources.delete(handleKey({ operation: 'fileClose', id: body.preparationId }));
    }
    if (this.signal.aborted) {
      if (cleanup) this.release(cleanup);
      throw new Error(CONNECTION_ERRORS.interrupted);
    }
    if (cleanup?.id) this.resources.set(handleKey(cleanup), cleanup);
    return result;
  }

  private release(body: Operation) {
    void this.control.request('request', body).catch(() => {
      // A disconnected host releases all remaining resources when it drops the authenticated session.
    });
  }

  close(shared: boolean, interruptBulk?: InterruptBulk) {
    this.lifetime.abort();
    this.rpc.close();
    if (shared) for (const body of this.resources.values()) {
      // No transport teardown will wake this client's local receivers while another user holds the link.
      if (body.operation === BULK_OPERATION && body.transferId && body.epoch) {
        interruptBulk?.(body.transferId, body.epoch);
      }
      this.release(body);
    }
    this.resources.clear();
  }
}

function closeOperation(input: Operation, result: unknown): Operation | undefined {
  if (input.operation === 'remoteDesktop') return { operation: input.operation, action: 'close', id: input.id };
  if (input.operation === 'guiResourceOpen' && typeof result === 'string') {
    return { operation: 'guiResourceClose', id: result };
  }
  if (!result || typeof result !== 'object') return;
  const info = result as { sessionId?: string; id?: string; preparationId?: string };
  if (input.operation === 'guiFilePreviewOpen') {
    if (typeof info.sessionId === 'string') return { operation: 'guiFilePreviewClose', id: info.sessionId };
    return;
  }
  const id = info.id ?? info.preparationId;
  if (typeof id !== 'string') return;
  return { operation: input.operation === 'videoOpen' ? 'videoClose' : 'fileClose',
    threadId: input.transferId ?? input.threadId, id };
}
