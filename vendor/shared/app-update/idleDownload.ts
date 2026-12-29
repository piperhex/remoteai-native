const IDLE_MS = 60_000;

/** One idle opportunity per trigger. Waiting longer never replays a failed request. */
export function idleDownload(options: {
  eligible(): Promise<boolean>; run(active: () => boolean): Promise<void>; now?: () => number;
}) {
  const now = options.now ?? Date.now;
  let touched = now();
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let disposed = false;
  const schedule = () => {
    clearTimeout(timer);
    if (running || disposed) return;
    timer = setTimeout(() => { void tick(); }, Math.max(0, IDLE_MS - (now() - touched)));
  };
  const tick = async () => {
    if (running || disposed) return;
    const current = revision;
    const active = () => !disposed && revision === current && now() - touched >= IDLE_MS;
    running = true;
    try { if (await options.eligible() && active()) await options.run(active); }
    catch { /* Wait for a new trigger. */ }
    finally {
      running = false;
      if (revision !== current) schedule();
    }
  };
  schedule();
  return {
    touch: () => { revision++; touched = now(); schedule(); },
    dispose: () => { disposed = true; clearTimeout(timer); },
  };
}
