import { DesktopPointer } from '../../../vendor/shared/remote-desktop/input';
import type { DesktopInput } from '../../../vendor/shared/remote-desktop/protocol';

const HOST_ECHO_DELAY = 150;

/** A move and the following press must reach Windows as one batch. If Windows rejects
 * the move, it must also discard the press instead of clicking the old location. */
export function tabletMouseInput(send: (events: DesktopInput[]) => void) {
  let batch: DesktopInput[] = [];
  let lastMove = -Infinity;
  let followTimer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    const events = batch;
    batch = [];
    if (events.length) send(events);
  };
  const enqueue = (event: DesktopInput) => {
    if (!batch.length) queueMicrotask(flush);
    if (event.kind === 'move') {
      clearTimeout(followTimer);
      lastMove = Date.now();
    }
    batch.push(event);
  };
  const pointer = new DesktopPointer(enqueue);
  return {
    pointer,
    follow(x: number, y: number) {
      // Delayed echoes of a swipe must not pull the moving panel back under the user's finger.
      clearTimeout(followTimer);
      const delay = HOST_ECHO_DELAY - (Date.now() - lastMove);
      if (delay <= 0) pointer.follow(x, y);
      // Windows only emits changes, so keep the final position even if it arrived during the swipe.
      else followTimer = setTimeout(() => pointer.follow(x, y), delay);
    },
    wheel(delta: number, horizontal = false) {
      pointer.synchronize();
      enqueue({ kind: 'wheel', delta, horizontal });
    },
    reset() {
      clearTimeout(followTimer);
      pointer.release();
      flush();
      pointer.dispose();
      lastMove = -Infinity;
    },
  };
}
