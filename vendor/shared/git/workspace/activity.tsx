import { useMemo, useSyncExternalStore } from 'react';
import { Button, Tag, Typography } from 'antd';
import { displayError, getLocale } from '../../localization/browserClient';
import type { GitClient } from '../../remote-chat/gitTypes';
import { getGuiToolWatch, withGuiToolWatch } from '../../remote-chat/toolUpdates';
import { gitWorkflowRead, GIT_WORKFLOW, type GitExtensions } from '../../remote-chat/gitExtras/protocol';
import { label, type Label } from './model';

interface Entry {
  id: number; label: Label; cwd: string; date: number; status: 'running' | 'completed' | 'failed';
  command: string; error?: unknown;
}

const operations: Record<string, string> = {
  update: 'git fetch + merge / rebase', integrate: 'git merge / rebase',
  push: 'git push', pull: 'git pull', fetch: 'git fetch', stage: 'git add', unstage: 'git restore --staged',
  discard: 'git restore', save: 'git stash', applySave: 'git stash apply', createTag: 'git tag',
  pushTag: 'git push', deleteTag: 'git tag -d', createBranch: 'git branch', renameBranch: 'git branch -m',
  deleteBranch: 'git branch -d', switchBranch: 'git switch', addRemote: 'git remote add',
  editRemote: 'git remote set-url', removeRemote: 'git remote remove', init: 'git init', clone: 'git clone',
  applyPatch: 'git apply', newTree: 'git worktree add', manageTree: 'git worktree', pruneTrees: 'git worktree prune',
  commit: 'git commit', prCheckout: 'git switch --detach', prMerge: 'GitHub', prReview: 'GitHub', newPr: 'GitHub',
  switch: 'git switch', reset: 'git reset', checkout: 'git checkout', cherryPick: 'git cherry-pick',
  revert: 'git revert', rebase: 'git rebase', reword: 'git rebase', undo: 'git update-ref',
};

const categories: Record<keyof GitExtensions, Label> = {
  staging: 'editing', timeline: 'history', workspace: 'tools', sync: 'sync',
};

/** A panel owns its journal. Record operation names and results, never patches, credentials or request bodies. */
function journal(source: GitClient) {
  let next = 0;
  let items: Entry[] = [];
  const listeners = new Set<() => void>();
  const publish = (rows: Entry[]) => { items = rows; for (const listener of listeners) listener(); };
  async function record<T>(category: Label, cwd: string, command: string, task: () => Promise<T>) {
    const entry: Entry = { id: ++next, label: category, cwd, command, date: Date.now(), status: 'running' };
    publish([entry, ...items].slice(0, 50));
    const finish = (status: Entry['status'], error?: unknown) =>
      publish(items.map(item => item.id === entry.id ? { ...entry, status, error } : item));
    try {
      const result = await task();
      finish('completed');
      return result;
    } catch (error) {
      finish('failed', error);
      throw error;
    }
  }
  function observe<T>(tool: keyof GitExtensions, cwd: string, request: { action: string }, task: () => Promise<T>) {
    if (gitWorkflowRead({ operation: GIT_WORKFLOW, tool, request })) return task();
    const key = 'mode' in request && typeof request.mode === 'string' ? request.mode : request.action;
    const customSave = key === 'save' && (tool === 'staging' || ('shelve' in request && request.shelve));
    const op = customSave ? '' : operations[key] ?? '';
    const name = tool === 'workspace' ? workspaceLabel(key) : categories[tool];
    return record(name, cwd, op, task);
  }
  const client: GitClient = {
    ...source,
    action: req => record('sync', req.cwd, operations[req.action], () => source.action(req)),
    commit: req => record('editing', req.cwd, 'git commit', () => source.commit(req)),
    revision: req => record('history', req.cwd, operations[req.action], () => source.revision(req)),
    fileAction: req => record('fileAction', req.cwd, req.action === 'rollback' ? 'git restore' : '',
      () => source.fileAction(req)),
    resolveConflict: req => record('history', req.cwd, 'git add', () => source.resolveConflict(req)),
    continueIntegration: (cwd, version) => record('history', cwd, '', () => source.continueIntegration(cwd, version)),
    staging: source.staging && ((cwd, req) => observe('staging', cwd, req, () => source.staging!(cwd, req))),
    timeline: source.timeline && ((cwd, req) => observe('timeline', cwd, req, () => source.timeline!(cwd, req))),
    sync: source.sync && withGuiToolWatch<GitExtensions['sync']>(
      (cwd, req) => observe('sync', cwd, req, () => source.sync!(cwd, req)), getGuiToolWatch(source.sync) ?? source.watch),
    workspace: source.workspace && ((cwd, req) => observe('workspace', cwd, req, () => source.workspace!(cwd, req))),
  };
  return {
    client, snapshot: () => items, clear: () => publish([]),
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}

function workspaceLabel(action: string): Label {
  if (['newPr', 'prCheckout', 'prReview', 'prMerge'].includes(action)) return 'prs';
  if (action === 'setGroups') return 'groups';
  if (action === 'ignore') return 'ignore';
  if (action === 'applyPatch') return 'patches';
  if (action.endsWith('Tree') || action === 'pruneTrees' || action === 'acceptFiles') return 'trees';
  return 'saves';
}

export type GitJournal = ReturnType<typeof journal>;
export const useGitJournal = (client: GitClient, cwd: string) => useMemo(() => journal(client), [client, cwd]);

export function Activity({ log }: { log: GitJournal }) {
  const rows = useSyncExternalStore(log.subscribe, log.snapshot);
  return <div className="git-tools-stack">
    <Typography.Text type="secondary">{label('journalHint')}</Typography.Text>
    <div className="git-tools-scroll git-extra-list">
      {!rows.length && <p className="git-extra-item">{label('empty')}</p>}
      {rows.map(row => <section key={row.id} className="git-extra-group git-tools-stack">
        <div className="git-tools-row">
          <strong>{label(row.label)}</strong>
          {row.command && <code>{row.command}</code>}
          <Tag color={row.status === 'failed' ? 'error' : row.status === 'running' ? 'processing' : 'success'}>
            {label(row.status)}</Tag>
          <time>{new Date(row.date).toLocaleTimeString(getLocale())}</time>
        </div>
        <small>{row.cwd}</small>
        {row.status === 'failed' && <div className="git-tools-danger">{displayError(row.error)}</div>}
      </section>)}
    </div>
    <div><Button disabled={!rows.length} onClick={log.clear}>{label('clear')}</Button></div>
  </div>;
}
