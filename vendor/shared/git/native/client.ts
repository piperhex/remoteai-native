import type { GitClient } from '../../remote-chat/gitTypes';
import type { DeviceActions, GitReply, Method, Methods } from './protocol';
import { withGuiToolWatch, type WatchGuiTool } from '../../remote-chat/toolUpdates';
import type { SyncClient } from '../../remote-chat/gitExtras/sync';

const REPLY_TIMEOUT = 5 * 60_000;
interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** One sequence per WebView lifetime, even across theme, language and connection changes. */
export function createDocumentClient(post: (text: string) => void) {
  let nextId = 0;
  const pending = new Map<number, Pending>();
  const subscriptions = new Map<number, (reply: GitReply) => void>();
  const watch: WatchGuiTool = (input, receive, unavailable) => {
    const id = ++nextId;
    subscriptions.set(id, reply => {
      if (reply.error) { subscriptions.delete(id); unavailable(); }
      else (receive as (data: unknown) => void)(reply.data);
    });
    try { post(JSON.stringify({ type: 'watch', id, input })); }
    catch { subscriptions.delete(id); unavailable(); }
    return () => {
      if (!subscriptions.delete(id)) return;
      try { post(JSON.stringify({ type: 'unwatch', id })); }
      catch { /* A closed WebView releases its subscriptions on the native side. */ }
    };
  };
  function request<K extends Method>(method: K, ...args: Parameters<Methods[K]>) {
    type Reply = Awaited<ReturnType<Methods[K]>>;
    return new Promise<Reply>((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('client.gitStaging.unavailable'));
      }, REPLY_TIMEOUT);
      pending.set(id, { resolve: value => resolve(value as Reply), reject, timer });
      try { post(JSON.stringify({ type: 'request', id, method, args })); }
      catch (error) {
        clearTimeout(timer); pending.delete(id); reject(error);
      }
    });
  }
  function receive(reply: GitReply) {
    const subscriber = subscriptions.get(reply.id);
    if (subscriber) { subscriber(reply); return; }
    const entry = pending.get(reply.id);
    if (!entry) return;
    pending.delete(reply.id);
    clearTimeout(entry.timer);
    if (reply.error) entry.reject(new Error(reply.error));
    else entry.resolve(reply.data);
  }
  const checks: NonNullable<GitClient['checks']> = {
    watch,
    snapshot: cwd => request('snapshot', cwd),
    run: (cwd, check, revision) => request('run', cwd, check, revision),
  };
  const client: GitClient = {
    watch,
    settings: auto => auto === undefined ? request('settings') : request('settings', auto),
    repository: (cwd, discover) => request('repository', cwd, !!discover),
    changes: cwd => request('changes', cwd),
    history: (cwd, skip) => request('history', cwd, skip),
    commitFiles: (cwd, hash) => request('commitFiles', cwd, hash),
    diff: (cwd, path, commit, scope) => request('diff', cwd, path, commit, scope),
    generateMessage: input => request('generateMessage', input),
    action: input => request('action', input),
    revision: input => request('revision', input),
    commit: input => request('commit', input),
    fileAction: input => request('fileAction', input),
    conflict: (cwd, path) => request('conflict', cwd, path),
    resolveConflict: input => request('resolveConflict', input),
    continueIntegration: (cwd, version) => request('continueIntegration', cwd, version),
    staging: (cwd, input) => request('staging', cwd, input),
    sync: withGuiToolWatch<SyncClient>((cwd, input) => request('sync', cwd, input), watch),
    timeline: (cwd, input) => request('timeline', cwd, input),
    workspace: (cwd, input) => request('workspace', cwd, input),
  };
  const device: DeviceActions = {
    copy: text => request('copy', text),
    savePatch: text => request('savePatch', text),
    loadPatch: () => request('loadPatch'),
    downloadPatch: (cwd, hash) => request('downloadPatch', cwd, hash),
  };
  return { client, checks, device, receive };
}
