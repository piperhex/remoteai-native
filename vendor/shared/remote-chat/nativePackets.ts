import type { NativeChatTarget, NativeSessionCipher } from './nativeSessionCipher';
import { MAX_PACKET_PLAIN_BYTES } from './packetCompression';

const DATA_PACKETS = 64;
const CONTROL_PACKETS = 32;
// The compatible chat wire format is hex; reserve ciphertext bytes before async encryption finishes.
export const NATIVE_PACKET_WIRE_BYTES = (MAX_PACKET_PLAIN_BYTES + 12 + 16) * 2;
export function nativePacketWireBytes(text: string) {
  // A UTF-16 unit needs at most three UTF-8 bytes. Include hex expansion and the optional outer batch.
  return Math.min(NATIVE_PACKET_WIRE_BYTES, text.length * 6 + 56) + 4;
}

/** Bounded asynchronous AEAD queues reserve capacity for heartbeats and acknowledgements. */
export class NativePackets {
  private readonly sending = new Map<string, number>();
  private readonly directBytes = new Map<string, number>();
  private bytes = 0;
  private controls = 0;
  private receiving = 0;
  private closed = false;
  constructor(private readonly cipher: NativeSessionCipher, private readonly failed: () => void,
    private readonly drained: () => void, private readonly retryable = true) {}
  get bufferedAmount() { return this.bytes; }
  pendingBytes(peer?: string) { return peer ? this.directBytes.get(peer) ?? 0 : 0; }

  send(options: { key?: string; text: string; compress: boolean; write: (payload: string) => void;
    available: number; standby?: boolean; target?: NativeChatTarget; sendFailed?: () => void }) {
    if (this.closed) return false;
    const { key, text, compress, write } = options;
    const direct = options.target && this.cipher.sendDirect;
    const peer = direct && key ? options.target?.peer : undefined;
    // A suspended RTC write must leave room for a relay probe and a full retransmission.
    // First attempts on the standby path cannot consume that last slot either.
    if (key) {
      if (this.sending.has(key)) return true;
      const reserve = direct || options.standby ? 1 : 0;
      const bytes = nativePacketWireBytes(text);
      if (this.sending.size >= DATA_PACKETS - reserve
        || this.bytes + bytes + reserve * (NATIVE_PACKET_WIRE_BYTES + 4) > options.available) return false;
      this.sending.set(key, bytes);
      this.bytes += bytes;
      if (peer) this.directBytes.set(peer, this.pendingBytes(peer) + bytes);
    } else {
      if (this.controls >= CONTROL_PACKETS - (direct ? 1 : 0)) return false;
      this.controls++;
    }
    const sent = direct ? direct.call(this.cipher, options.target!, text, compress)
      : this.cipher.encrypt(text, compress).then(payload => { if (!this.closed) write(payload); });
    void sent.catch(() => {
      if (!this.closed) (direct ? options.sendFailed ?? this.failed : this.failed)();
    }).finally(() => {
        if (key) this.release(key, peer);
        else this.controls--;
        if (!this.closed) this.drained();
      });
    return true;
  }

  private release(key: string, peer?: string) {
    const bytes = this.sending.get(key) ?? 0;
    this.sending.delete(key);
    this.bytes -= bytes;
    if (!peer) return;
    const remaining = this.pendingBytes(peer) - bytes;
    if (remaining > 0) this.directBytes.set(peer, remaining);
    else this.directBytes.delete(peer);
  }

  receive(payload: string, accept: (text: string) => void) {
    if (this.closed) return;
    if (this.receiving >= DATA_PACKETS + CONTROL_PACKETS) {
      // Version 2 retransmits unacknowledged frames; legacy streams must reconnect instead of losing data silently.
      if (!this.retryable) this.failed();
      return;
    }
    this.receiving++;
    void this.cipher.decrypt(payload).then(text => { if (!this.closed && text !== null) accept(text); })
      .catch(() => { if (!this.closed) this.failed(); }).finally(() => { this.receiving--; });
  }
  close() { this.closed = true; this.sending.clear(); this.directBytes.clear(); this.bytes = 0; }
}
