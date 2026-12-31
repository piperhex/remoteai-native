import { getGuiToolWatch } from '../toolUpdates';
import { callProject, projectReply, ProjectFailure } from './project';
import { GIT_WORKFLOW } from './protocol';
import type { SyncClient, SyncResponse } from './sync';

interface Listener {
  receive: (reply: ReturnType<typeof projectReply>) => void;
  fail: (reason: unknown) => void;
  interrupted: (cancel: boolean) => void;
  manual: (refreshing: boolean) => void;
}

function terminal(reason: unknown) {
  // Missing/expired handles are RPC errors on older hosts, not worker replies.
  const message = reason instanceof Error ? reason.message : reason;
  return reason instanceof ProjectFailure || message === 'client.gitProject.expired';
}

/** Only the original host, directory and opaque job ID are needed after start. */
export function monitorProject(sync: SyncClient, cwd: string, job: string, listener: Listener) {
  const request = { action: 'projectStatus', job } as const;
  let stop: (() => void) | undefined;
  let manual = false;
  let connected = false;
  let generation = 0;
  let completion: (() => void) | undefined;
  let closed = false;
  let reading = false;
  let reconnect = false;
  // Opening the checkout while its picker is suspended would drop the selection.
  const deliver = (done: () => void) => {
    if (closed) return;
    if (connected) done();
    else completion ??= done;
  };
  const reject = (reason: unknown, cancel = false) => {
    if (closed) return;
    if (terminal(reason)) deliver(() => listener.fail(reason));
    else listener.interrupted(cancel);
  };
  // Legacy hosts have no push channel. Read once initially, then only on
  // explicit refresh or reconnect, coalescing a reconnect during a stale read.
  const refresh = (resuming = false) => {
    if (closed || !manual || !connected) return;
    if (reading) { reconnect ||= resuming; return; }
    reading = true;
    listener.manual(true);
    void callProject(sync, cwd, request).then(reply => {
      if (connected || reply.kind !== 'running') deliver(() => listener.receive(reply));
    }).catch(reason => reject(reason)).finally(() => {
      reading = false;
      if (closed) return;
      if (reconnect && connected) { reconnect = false; refresh(); }
      else listener.manual(false);
    });
  };
  const observe = () => {
    const version = generation;
    const current = () => !closed && !manual && connected && generation === version;
    const fallback = () => {
      if (!current()) return;
      manual = true;
      stop?.();
      stop = undefined;
      refresh();
    };
    const watch = getGuiToolWatch(sync);
    if (!watch) { fallback(); return; }
    const input = { operation: GIT_WORKFLOW, tool: 'sync', cwd, request };
    try {
      const unsubscribe = watch<SyncResponse>(input, data => {
        if (!current()) return;
        try { listener.receive(projectReply(data)); } catch (reason) {
          if (terminal(reason)) listener.fail(reason);
          else fallback();
        }
      }, fallback);
      if (!current()) unsubscribe();
      else stop = unsubscribe;
    } catch { fallback(); }
  };
  const setConnected = (next: boolean) => {
    if (closed || connected === next) return;
    connected = next;
    if (!connected) {
      // The native bridge clears subscriptions when backgrounded. A late event
      // from that subscription must not replace the current watch or its result.
      ++generation;
      reconnect = false;
      stop?.();
      stop = undefined;
    } else if (completion) completion();
    else if (manual) refresh(true);
    else observe();
  };
  const cancel = () => {
    void callProject(sync, cwd, { action: 'cancelProject', job }).then(reply => {
      // An acknowledgement may predate a newer progress notification.
      if (reply.kind !== 'running') deliver(() => listener.receive(reply));
    }).catch(reason => reject(reason, true));
  };
  return { setConnected, cancel, refresh, close: () => { closed = true; stop?.(); } };
}
