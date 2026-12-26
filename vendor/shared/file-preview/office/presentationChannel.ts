import {
  isPresentationEvent, type OpenPresentationFrame, type PresentationCommand, type PresentationEvent,
  type PresentationSnapshot,
} from './presentationProtocol';

const snapshotTimeout = 60_000;
interface PendingSnapshot {
  id: number;
  resolve(snapshot: PresentationSnapshot): void;
  reject(error: Error): void;
  timer: number;
}

/** The iframe can return bytes only for a live request on its own port. */
export class PresentationChannel {
  private readonly channel = new MessageChannel();
  private pending = new Map<number, PendingSnapshot>();
  private sequence = 0;
  private closed = false;

  constructor(receive: (event: PresentationEvent) => void) {
    this.channel.port1.onmessage = ({ data }) => {
      if (this.closed || !isPresentationEvent(data)) return;
      if (data.type !== 'snapshot' && data.type !== 'snapshotError') return receive(data);
      const task = this.pending.get(data.id);
      if (!task) return;
      this.pending.delete(task.id);
      window.clearTimeout(task.timer);
      if (data.type === 'snapshot') task.resolve(data);
      else task.reject(new Error('Presentation serialization failed'));
    };
  }

  open(frame: HTMLIFrameElement, message: OpenPresentationFrame) {
    if (this.closed || !frame.isConnected || !frame.contentWindow) return;
    const transfer: Transferable[] = [this.channel.port2];
    if (message.file) transfer.push(message.file);
    frame.contentWindow.postMessage(message, '*', transfer);
  }

  send(message: PresentationCommand) {
    if (!this.closed) this.channel.port1.postMessage(message);
  }

  snapshot() {
    return new Promise<PresentationSnapshot>((resolve, reject) => {
      if (this.closed) throw new Error('Presentation closed');
      const id = ++this.sequence;
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Presentation serialization timed out'));
      }, snapshotTimeout);
      this.pending.set(id, { id, timer, resolve, reject });
      this.send({ type: 'snapshot', id });
    });
  }

  close() {
    this.closed = true;
    this.channel.port1.close();
    for (const task of this.pending.values()) {
      window.clearTimeout(task.timer);
      task.reject(new Error('Presentation closed'));
    }
    this.pending.clear();
  }
}
