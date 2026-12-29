import { WebhookError, type WebhookApi } from '../protocol';
import type { Actions, DocumentMessage, Reply } from './protocol';

interface Waiting {
  accept: (reply: Reply) => void;
  timer: ReturnType<typeof setTimeout>;
}

// The account client owns the HTTP deadline. This only guards a lost bridge response.
const REPLY_MS = 90_000;

export function createDocumentClient(post: (message: DocumentMessage) => void) {
  const waiting = new Map<number, Waiting>();
  let sequence = 0;
  function call<K extends keyof Actions>(method: K, ...args: Parameters<Actions[K]>) {
    type Result = Awaited<ReturnType<Actions[K]>>;
    return new Promise<Result>((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new WebhookError(method === 'forward' ? 'client.webhooks.unknown' : 'client.webhooks.failed'));
      }, REPLY_MS);
      waiting.set(id, { timer, accept: reply => {
        if (reply.error) reject(new WebhookError(reply.error));
        else resolve(reply.data as Result);
      } });
      try { post({ type: 'request', method, args, id } as DocumentMessage); }
      catch (error) { clearTimeout(timer); waiting.delete(id); reject(error); }
    });
  }

  function receive(reply: Reply) {
    const entry = waiting.get(reply.id);
    if (!entry) return;
    waiting.delete(reply.id);
    clearTimeout(entry.timer);
    entry.accept(reply);
  }

  const client: WebhookApi = {
    snapshot: () => call('snapshot'),
    open: id => call('open', id),
    create: input => call('create', input),
    rotate: id => call('rotate', id),
    edit: (action, id) => call('edit', action, id),
    setTarget: (id, target) => call('setTarget', id, target),
    setProject: (id, cwd) => call('setProject', id, cwd),
    projects: (device, search, cursor) => call('projects', device, search, cursor),
    conversations: (id, search, cursor, target) => call('conversations', id, search, cursor, target),
    forward: draft => call('forward', draft),
  };
  return { client, receive, copy: (value: string) => call('copy', value) };
}
