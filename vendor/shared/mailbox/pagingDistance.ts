const INITIAL_PAGE_MS = 400;
const RENDER_MARGIN_MS = 100;
const GESTURE_GAP_MS = 180;
const MAX_LEAD_SCREENS = 2;

/** Velocity is measured in CSS px (or native dp) per millisecond. */
export function mailPagingDistance(viewport: number, velocity = 0, latency = INITIAL_PAGE_MS) {
  const ahead = velocity * (latency + RENDER_MARGIN_MS);
  return Math.min(viewport * MAX_LEAD_SCREENS, Math.max(viewport, ahead));
}

/** Keep one page ahead while moving down. Discard old momentum after a pause or a layout correction. */
export class MailPagingPace {
  private sample?: { offset: number; at: number };
  private speed = 0;
  private latency?: number;

  reset() {
    this.sample = undefined;
    this.speed = 0;
  }

  scroll(offset: number, now: number) {
    const last = this.sample;
    this.sample = { offset, at: now };
    if (!last || now <= last.at || now - last.at > GESTURE_GAP_MS || offset < last.offset) {
      this.speed = 0;
      return;
    }
    const current = (offset - last.offset) / (now - last.at);
    this.speed = this.speed ? (this.speed + current) / 2 : current;
  }

  loaded(durationMs: number) {
    this.latency = this.latency === undefined ? durationMs : (this.latency + durationMs) / 2;
  }

  distance(viewport: number) {
    return mailPagingDistance(viewport, this.speed, this.latency);
  }
}
