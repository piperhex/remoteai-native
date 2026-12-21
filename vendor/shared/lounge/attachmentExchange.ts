import { toByteArray } from 'base64-js';
import { imageMime } from '../remote-chat/imageDataUrl';
import { ChatRpc } from '../remote-chat/rpc';
import type { RpcMessage, RpcRequest } from '../remote-chat/protocol';
import { base64Bytes } from '../remote-chat/policy';
import { ATTACHMENT_CHUNK_BYTES, AttachmentInterrupted, isMapAttachment, type AttachmentSource, type AttachmentSink,
  type LoungeAttachment } from './attachments';

const PROTOCOL = 'lounge-attachment-v1';
const MAP_THUMBNAIL = 'mind-map-thumbnail-v1';
const MAX_THUMBNAIL_URL = Math.ceil(ATTACHMENT_CHUNK_BYTES / 3) * 4 + 'data:image/webp;base64,'.length;
const SIGNATURE_LENGTH = 16; // 12 bytes cover the PNG, JPEG and WebP signatures.

// A preview must fit one acknowledgement. A peer cannot supply an external URL or an active document.
export function validMapThumbnail(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX_THUMBNAIL_URL) return false;
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4 || base64Bytes(value) > ATTACHMENT_CHUNK_BYTES) return false;
  const header = toByteArray(match[2].slice(0, SIGNATURE_LENGTH));
  return imageMime(String.fromCharCode(...header)) === match[1];
}

/** Bounded, acknowledged chunks keep large files out of message frames and whole-file base64 buffers. */
export class AttachmentExchange {
  private readonly rpc: ChatRpc;
  private serving = false;
  private readonly requests: RpcRequest[] = [];
  private closed = false;
  private reader?: Promise<AttachmentSource | undefined>;
  constructor(private readonly options: {
    fileId: string; source: () => AttachmentSource | undefined | Promise<AttachmentSource | undefined>;
    send: (message: RpcMessage) => Promise<void>;
  }) {
    this.rpc = new ChatRpc({ send: options.send, prefix: 'attachment', event: () => {} });
  }
  /** Once a sender accepts a peer, that peer can finish even if the conversation is deleted. */
  claimSource() {
    if (!this.closed) this.reader ??= this.resolveSource();
  }
  private async resolveSource() {
    try { return await this.options.source(); }
    catch { return undefined; } // The peer receives the same unavailable response as a missing file.
  }
  receive(message: RpcMessage) {
    if (this.closed) return;
    if (message.kind === 'request') {
      if (this.requests.length >= 2) { this.close(); return; }
      this.requests.push(message); void this.serve(); return;
    }
    this.rpc.receive(message);
  }
  private async serve() {
    if (this.serving || this.closed) return;
    this.serving = true;
    try { while (!this.closed && this.requests.length) await this.answer(this.requests.shift()!); }
    finally { this.serving = false; }
  }
  private async answer(message: RpcRequest) {
    try {
      const body = message.body as { protocol?: string; offset?: number; length?: number } | undefined;
      this.claimSource();
      const file = await this.reader;
      if (this.closed) return;
      if (!file) this.reader = undefined;
      if (message.method === 'request' && body?.protocol === MAP_THUMBNAIL && isMapAttachment(this.options.fileId)) {
        const data = await file?.mapThumbnail?.();
        if (!validMapThumbnail(data)) throw new Error('client.lounge.fileUnavailable');
        if (!this.closed) await this.options.send({ kind: 'response', id: message.id, data });
        return;
      }
      if (message.method !== 'request' || !file || body?.protocol !== PROTOCOL || !Number.isSafeInteger(body.offset)
        || !Number.isSafeInteger(body.length) || body.offset! < 0 || body.length! < 1
        || body.length! > ATTACHMENT_CHUNK_BYTES || body.offset! + body.length! > file.size) {
        throw new Error('client.lounge.fileUnavailable');
      }
      const data = await file.read(body.offset!, body.length!);
      if (!this.closed) await this.options.send({ kind: 'response', id: message.id, data });
    } catch {
      if (!this.closed) await this.options.send({ kind: 'response', id: message.id,
        error: 'client.lounge.fileUnavailable' }).catch(() => this.close());
    }
  }
  async mapThumbnail(): Promise<string> {
    if (this.closed || !isMapAttachment(this.options.fileId)) throw new Error('client.lounge.fileUnavailable');
    const data = await this.rpc.request<unknown>('request', { protocol: MAP_THUMBNAIL });
    if (!validMapThumbnail(data)) throw new Error('client.lounge.fileUnavailable');
    return data;
  }
  async download(file: LoungeAttachment, sink: AttachmentSink, options: {
    signal?: AbortSignal; progress?: (fraction: number) => void;
  } = {}) {
    const cancel = () => this.close();
    options.signal?.addEventListener('abort', cancel, { once: true });
    try {
      if (this.closed || options.signal?.aborted) throw new AttachmentInterrupted();
      for (let offset = 0; offset < file.size; offset += ATTACHMENT_CHUNK_BYTES) {
        if (this.closed || options.signal?.aborted) throw new AttachmentInterrupted();
        const length = Math.min(ATTACHMENT_CHUNK_BYTES, file.size - offset);
        const data = await this.read(offset, length, file.kind === 'image');
        await sink.write(data);
        options.progress?.((offset + length) / file.size);
      }
      if (this.closed || options.signal?.aborted) throw new AttachmentInterrupted();
      return await sink.finish();
    } catch (error) { await sink.abort(); throw error; }
    finally { options.signal?.removeEventListener('abort', cancel); }
  }
  async read(offset: number, length: number, image = false): Promise<string> {
    if (this.closed) throw new Error('client.lounge.fileUnavailable');
    const data = await this.rpc.request<unknown>('request', { protocol: PROTOCOL, offset, length })
      .catch(error => { throw image ? new AttachmentInterrupted() : error; });
    if (typeof data !== 'string' || data.length > Math.ceil(length / 3) * 4
      || !/^[A-Za-z0-9+/]*={0,2}$/.test(data) || base64Bytes(data) !== length) {
      throw new Error('client.lounge.fileUnavailable');
    }
    return data;
  }
  close() { this.closed = true; this.reader = undefined; this.requests.length = 0; this.rpc.close(); }
}
