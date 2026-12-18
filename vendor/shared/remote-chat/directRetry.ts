const QUICK_RETRIES = 2;
const MAX_DELAY_SECONDS = 60;
// Even a one-second minimum reaches the cap in six doublings.
const MAX_DOUBLINGS = Math.ceil(Math.log2(MAX_DELAY_SECONDS));
const JITTER = 0.2;

/** Keep initial recovery fast, then spread repeated attempts across sessions.
 * Sample once per attempt so a heartbeat cannot redraw an earlier deadline.
 */
export class DirectRetry {
  private retries = 0;
  private jitter = 1;

  reset() {
    this.retries = 0;
    this.jitter = 1;
  }

  restarted() {
    this.retries++;
    if (this.retries < QUICK_RETRIES) return;
    this.jitter = 1 - Math.random() * JITTER;
  }

  delaySeconds(minimum: number) {
    // The live policy can exceed the cap and must remain a lower bound.
    if (this.retries < QUICK_RETRIES) return minimum;
    const doublings = Math.min(MAX_DOUBLINGS, this.retries - QUICK_RETRIES + 1);
    const ceiling = Math.min(MAX_DELAY_SECONDS, minimum * 2 ** doublings);
    return Math.max(minimum, ceiling * this.jitter);
  }
}
