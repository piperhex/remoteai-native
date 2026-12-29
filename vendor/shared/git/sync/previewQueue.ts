import type { SyncClient, SyncRequest } from '../../remote-chat/gitExtras/sync';

type Queue = { active: number; waiting: (() => void)[] };
const queues = new WeakMap<SyncClient, Queue>();
const MAX_PREVIEWS = 4;

export function loadPreview(
  sync: SyncClient, root: string, request: Extract<SyncRequest, { action: 'preview' }>, active: () => boolean,
) {
  return queuePreview(sync, active, () => sync(root, request));
}

/** Bound both remote refreshes and preview reads when a project opens many submodules. */
export async function queuePreview<T>(sync: SyncClient, active: () => boolean, run: () => Promise<T>) {
  const queue: Queue = queues.get(sync) ?? { active: 0, waiting: [] };
  queues.set(sync, queue);
  if (queue.active < MAX_PREVIEWS) queue.active++;
  else await new Promise<void>(resume => queue.waiting.push(resume));
  try {
    if (!active()) return;
    return await run();
  } finally {
    const next = queue.waiting.shift();
    if (next) next();
    else queue.active--;
  }
}
