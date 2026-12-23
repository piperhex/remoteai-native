import { ChatLink } from '../remote-chat/link';
import type { LinkOptions } from '../remote-chat/linkOptions';
import type { ChatSocket } from '../remote-chat/client/socket';
import type { RpcMessage } from '../remote-chat/protocol';
import { type AttachmentSource } from './attachments';
import { AttachmentExchange } from './attachmentExchange';
import { ImageStream, imageCredit } from './imageStream';
import { sendImageRecords } from './imageRelay';

const MAX_STREAMS = 8;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
type Binding = AttachmentExchange | ImageStream;
export interface TransferPeer<T extends Binding = Binding> {
  link: ChatLink;
  exchange: T;
}

function imageRelay(socket: ChatSocket, session: string) {
  const sendBatch = (records: readonly Uint8Array[], signal?: AbortSignal) =>
    sendImageRecords(socket, session, records, signal);
  return { available: () => socket.readyState === 1 && socket.bulkAvailable === true,
    send: (record: Uint8Array) => sendBatch([record]), sendBatch };
}

export class AttachmentPair {
  readonly link: ChatLink;
  private legacy?: AttachmentExchange;
  private readonly streams = new Map<string, ImageStream>();
  private readonly early = new Map<string, RpcMessage>();

  constructor(private readonly options: Omit<LinkOptions, 'message'> & {
    socket: ChatSocket; source: (file: string) => Promise<AttachmentSource | undefined>;
  }) {
    const { socket, binaryBulk, sessionId } = options;
    this.link = new ChatLink({ ...options, parallelP2p: false, message: message => this.receive(message),
      bulkRelay: binaryBulk ? imageRelay(socket, sessionId) : undefined });
    // Both peers opted into a shared binary channel in the authenticated pairing handshake.
    if (binaryBulk) this.link.bulk!.share();
  }

  bind(frame: Record<string, unknown>): TransferPeer {
    const { desktop, publicKey, binaryBulk, source } = this.options;
    const fileId = String(frame.fileId);
    if (frame.desktop !== desktop || frame.publicKey !== publicKey) throw new Error('invalid-peer');
    if (!binaryBulk) {
      if (this.legacy || frame.imageStreamV1) throw new Error('invalid-session');
      this.legacy = new AttachmentExchange({ fileId, source: () => source(fileId),
        send: message => this.link.send(message) });
      if (desktop) this.legacy.claimSource();
      return { link: this.link, exchange: this.legacy };
    }
    const id = String(frame.streamId), size = Number(frame.imageSize);
    if (frame.imageStreamV1 !== true || !UUID.test(id) || !UUID.test(fileId.toLowerCase())
      || !Number.isSafeInteger(size) || size < 1 || this.streams.size >= MAX_STREAMS || this.streams.has(id)) {
      throw new Error('invalid-image-stream');
    }
    const exchange = new ImageStream({ fileId, id, size }, this.link,
      desktop ? source(fileId).catch(() => undefined) : undefined);
    this.streams.set(id, exchange);
    const early = this.early.get(id);
    this.early.delete(id);
    if (early) exchange.receive(early);
    return { link: this.link, exchange };
  }

  private receive(message: RpcMessage) {
    if (this.legacy) { this.legacy.receive(message); return; }
    if (message.kind === 'event' || typeof message.id !== 'string' || !UUID.test(message.id)) return;
    const stream = this.streams.get(message.id);
    if (stream) { stream.receive(message); return; }
    // On a warm direct link the first request may beat the grant on the signalling socket.
    // Keep only its bounded credit, never a file ID supplied by a viewer or a whole request body.
    const limit = imageCredit(message);
    if (!limit || !this.options.desktop) return;
    if (this.early.size >= MAX_STREAMS) this.early.delete(this.early.keys().next().value!);
    this.early.set(message.id, { kind: 'request', id: message.id, method: 'request',
      body: { protocol: 'lounge-image-stream-v1', limit } });
  }

  release(id: string) {
    this.early.delete(id);
    this.streams.get(id)?.close();
    this.streams.delete(id);
  }

  close() {
    this.legacy?.close();
    this.early.clear();
    for (const stream of this.streams.values()) stream.close();
    this.streams.clear();
    this.link.close();
  }
}
