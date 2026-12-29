import type { GitClient } from '../../remote-chat/gitTypes';
import type { Call, DeviceActions, GitReply, GitWatch } from './protocol';
import { GIT_WORKFLOW, projectStatusWatch } from '../../remote-chat/gitExtras/protocol';
import { getGuiToolWatch } from '../../remote-chat/toolUpdates';

const unavailable = 'client.gitStaging.unavailable';
const invalid = 'client.git.invalidFileInformationRefreshAndTryAgain';
const MAX_TEXT = 2 * 1024 * 1024;

/** Accept only the selected project and the concrete roots reported by that computer. */
export function createGitBridge(client: GitClient, cwd: string, device: DeviceActions) {
  let roots = new Set([cwd]);
  const worktrees = new Map<string, string[]>();
  let discovery = 0;
  let last = 0;
  const subscriptions = new Map<number, { root?: string; stop: () => void }>();
  const checkRoot = (root: unknown) => {
    if (typeof root !== 'string' || !root) throw new Error(invalid);
    if (!roots.has(root) && ![...worktrees.values()].some(entries => entries.includes(root))) throw new Error(invalid);
  };
  const remove = (id: number) => {
    const item = subscriptions.get(id);
    subscriptions.delete(id);
    item?.stop();
  };
  const prune = () => {
    for (const [id, item] of subscriptions) {
      if (!item.root) continue;
      try { checkRoot(item.root); } catch { remove(id); }
    }
  };
  function observe(message: GitWatch, state: { connected: boolean; active: boolean }, emit: (reply: GitReply) => void) {
    const { id } = message;
    if (message.type === 'unwatch') { remove(id); return; }
    if (id <= last) return;
    last = id;
    const reject = () => {
      remove(id);
      emit({ type: 'reply', id, error: unavailable });
    };
    if (!state.connected || !state.active || subscriptions.size >= 16) { reject(); return; }
    try {
      const { operation, cwd: root, tool, request, skip, autoMessage } = message.input;
      const project = projectStatusWatch(message.input);
      const watch = project ? client.sync && (getGuiToolWatch(client.sync) ?? client.watch)
        : operation === GIT_WORKFLOW ? client.checks?.watch : client.watch;
      if (!watch) throw new Error(unavailable);
      let input: Record<string, unknown>;
      if (operation === 'guiGitSettings' && autoMessage === undefined) input = { operation };
      else {
        checkRoot(root);
        if (operation === 'guiGitChanges' || operation === 'guiGitRepository') input = { operation, cwd: root };
        else if (operation === 'guiGitHistory' && (skip === undefined || skip === 0)) input = { operation, cwd: root, skip: 0 };
        else if (project) input = project;
        else if (operation === GIT_WORKFLOW && tool === 'checks' && (request as { action?: string })?.action === 'snapshot') {
          input = { operation, cwd: root, tool, request: { action: 'snapshot' } };
        } else throw new Error(invalid);
      }
      const item = { root: input.cwd as string | undefined, stop: () => {} };
      subscriptions.set(id, item);
      item.stop = watch(input, data => {
        if (subscriptions.get(id) === item) emit({ type: 'reply', id, data });
      }, () => { if (subscriptions.get(id) === item) reject(); });
      if (!subscriptions.has(id)) item.stop();
    } catch { reject(); }
  }

  async function dispatch(call: Call) {
    if (call.method === 'settings') {
      const [auto] = call.args;
      if (auto !== undefined && typeof auto !== 'boolean') throw new Error(invalid);
      return client.settings(auto);
    }
    const [first] = call.args;
    if (['generateMessage', 'commit', 'action', 'revision', 'fileAction', 'resolveConflict'].includes(call.method)) {
      if (!first || typeof first !== 'object' || !('cwd' in first)) throw new Error(invalid);
      checkRoot(first.cwd);
    } else checkRoot(first);
    // Git payloads are further validated by the host's fixed operation handlers.
    switch (call.method) {
      case 'repository': {
        const [root, discover] = call.args;
        if (discover && root !== cwd && ![...worktrees.values()].some(entries => entries.includes(root))) {
          throw new Error(invalid);
        }
        const ticket = discover ? ++discovery : 0;
        const value = await client.repository(root, discover);
        if (ticket && ticket === discovery) {
          const entries = (value.repositories ?? []).filter(item => item.available);
          roots = new Set([cwd, root, ...entries.map(item => item.root)]);
          prune();
        }
        return value;
      }
      case 'changes': return client.changes(...call.args);
      case 'history': return client.history(...call.args);
      case 'commitFiles': return client.commitFiles(...call.args);
      case 'diff': return client.diff(...call.args);
      case 'generateMessage': return client.generateMessage(...call.args);
      case 'action': return client.action(...call.args);
      case 'revision': return client.revision(...call.args);
      case 'fileAction': return client.fileAction(...call.args);
      case 'commit': return client.commit(...call.args);
      case 'conflict': return client.conflict(...call.args);
      case 'resolveConflict': return client.resolveConflict(...call.args);
      case 'continueIntegration': return client.continueIntegration(...call.args);
      case 'sync': if (client.sync) return client.sync(...call.args); break;
      case 'staging': if (client.staging) return client.staging(...call.args); break;
      case 'timeline': if (client.timeline) return client.timeline(...call.args); break;
      case 'workspace': {
        if (!client.workspace) break;
        const [root, request] = call.args;
        const value = await client.workspace(root, request);
        if (value.kind === 'trees' && request.action === 'trees') {
          worktrees.set(root, value.trees.filter(tree => !tree.prunable).map(tree => tree.path));
          prune();
        }
        return value;
      }
      case 'snapshot': if (client.checks) return client.checks.snapshot(...call.args); break;
      case 'run': {
        if (!['build', 'lint', 'test', 'formatCheck', 'format'].includes(call.args[1])) throw new Error(invalid);
        if (client.checks) return client.checks.run(...call.args);
        break;
      }
      case 'downloadPatch': {
        const [folder, hash] = call.args;
        if (typeof hash !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(hash)) throw new Error(invalid);
        return device.downloadPatch(folder, hash);
      }
    }
    throw new Error(unavailable);
  }

  async function execute(call: Call, connected: boolean) {
    if (call.method === 'copy' || call.method === 'savePatch') {
      const [text] = call.args;
      if (typeof text !== 'string' || text.length > MAX_TEXT) throw new Error(invalid);
      return call.method === 'copy' ? device.copy(text) : device.savePatch(text);
    }
    if (call.method === 'loadPatch') return device.loadPatch();
    if (!connected) throw new Error('client.git.connectToYourComputerToUseGit');
    return dispatch(call);
  }

  const handle = async (call: Call, state: { connected: boolean; active: boolean }): Promise<GitReply> => {
    try {
      if (!state.active || call.id <= last) throw new Error(unavailable);
      // Ignore replayed packets, including those whose original mutation hasn't returned yet.
      last = call.id;
      return { type: 'reply', id: call.id, data: await execute(call, state.connected) };
    } catch (error) {
      const message = typeof error === 'string' ? error : error instanceof Error ? error.message : unavailable;
      return { type: 'reply', id: call.id, error: message || unavailable };
    }
  };
  return Object.assign(handle, { observe, close: () => {
    for (const id of subscriptions.keys()) remove(id);
  } });
}
