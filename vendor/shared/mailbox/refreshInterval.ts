export const DEFAULT_MAIL_REFRESH_SECONDS = 10;
export const MIN_MAIL_REFRESH_SECONDS = 5;
export const MAX_MAIL_REFRESH_SECONDS = 3600;
export const mailRefreshRange = `${MIN_MAIL_REFRESH_SECONDS}–${MAX_MAIL_REFRESH_SECONDS}`;

export function validMailRefreshSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) &&
    value >= MIN_MAIL_REFRESH_SECONDS && value <= MAX_MAIL_REFRESH_SECONDS;
}

export class MailRefreshInterval {
  private seconds = DEFAULT_MAIL_REFRESH_SECONDS;
  private listeners = new Set<() => void>();
  private writes = 0;
  constructor(private persist?: (seconds: number) => Promise<{ refreshSeconds: number }>) {}
  snapshot = () => this.seconds;
  get revision() { return this.writes; }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  sync(value: unknown, revision: number) {
    if (revision !== this.writes || !validMailRefreshSeconds(value) || value === this.seconds) return;
    this.seconds = value;
    this.listeners.forEach(listener => listener());
  }
  async save(seconds: number) {
    if (!this.persist || !validMailRefreshSeconds(seconds)) throw Error('client.mail.invalid');
    const revision = ++this.writes;
    const result = await this.persist(seconds);
    if (result.refreshSeconds !== seconds) throw Error('client.mail.failed');
    if (revision === this.writes) this.sync(seconds, ++this.writes);
  }
  schedule(tick: () => void) {
    const start = () => setInterval(tick, this.seconds * 1000);
    let timer = start();
    const stop = this.subscribe(() => { clearInterval(timer); timer = start(); });
    return () => { clearInterval(timer); stop(); };
  }
}
