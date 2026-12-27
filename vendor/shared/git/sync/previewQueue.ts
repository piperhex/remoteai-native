import type { SyncClient, SyncRequest } from '../../remote-chat/gitExtras/sync';

type Queue = { active: number; waiting: (() => void)[] };
const queues = new WeakMap<SyncClient, Queue>();
const MAX_PREVIEWS = 4;

/** Updating many submodules mounts every preview at once. Queue reads per connection and
 * drop obsolete work before dispatch so typing and switching projects stay responsive. */
export async function loadPreview(
  sync: SyncClient, root: string, request: Extract<SyncRequest, { action: 'preview' }>, active: () => boolean,
) {
  const queue: Queue = queues.get(sync) ?? { active: 0, waiting: [] };
  queues.set(sync, queue);
  if (queue.active < MAX_PREVIEWS) queue.active++;
  else await new Promise<void>(resume => queue.waiting.push(resume));
  try {
    if (!active()) return;
    return await sync(root, request);
  } finally {
    const next = queue.waiting.shift();
    if (next) next();
    else queue.active--;
  }
}
