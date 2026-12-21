import type { ChatSocket } from '../remote-chat/client/socket';
import { getChatPolicy, MIB } from '../remote-chat/policy';
import { AttachmentInterrupted } from './attachments';

// A server-enforced one-second limit applies to the entire socket, not to each image.
// Keep headroom for signalling, acknowledgements and authentication on the same socket.
const clocks = new WeakMap<ChatSocket, { queue: Promise<void>; next: number }>();
const MAX_BURST_MS = 100;
const USABLE_FRACTION = 0.8;

export async function sendImageRecords(socket: ChatSocket, session: string, records: readonly Uint8Array[],
  signal?: AbortSignal) {
  if (signal?.aborted) throw new AttachmentInterrupted();
  const { relayMaxMbPerSecond: mb, relayMaxFramesPerSecond: frames } = getChatPolicy('relay');
  if (mb < 0 && frames < 0) return socket.sendBulk!(session, records);
  if (mb === 0 || frames === 0) throw new AttachmentInterrupted();
  const clock = clocks.get(socket) ?? { queue: Promise.resolve(), next: 0 };
  clocks.set(socket, clock);
  const perFrame = frames > 0 ? 1 / frames : 0;
  const perByte = mb > 0 ? 1 / (mb * MIB) : 0;
  for (let start = 0; start < records.length;) {
    // Queue one burst at a time so other live image streams can make progress between bursts.
    const done = clock.queue.then(async () => {
      if (signal?.aborted) throw new AttachmentInterrupted();
      const wait = clock.next - Date.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      if (socket.readyState !== 1 || signal?.aborted) throw new AttachmentInterrupted();
      let end = start, cost = 0;
      do {
        const size = records[end].length + session.length + 5; // CSF1 session header.
        const duration = 1000 * Math.max(size * perByte, perFrame) / USABLE_FRACTION;
        if (end > start && cost + duration > MAX_BURST_MS) break;
        cost += duration;
        end++;
      } while (end < records.length);
      clock.next = Date.now() + Math.ceil(cost);
      await socket.sendBulk!(session, records.slice(start, end));
      start = end;
    });
    clock.queue = done.catch(() => undefined);
    await done;
  }
}
