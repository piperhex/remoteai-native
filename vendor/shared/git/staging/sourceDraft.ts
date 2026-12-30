import type { StagingResponse } from '../../remote-chat/gitExtras/staging';
import type { GitClient } from '../../remote-chat/gitTypes';
import type { targetFile } from './model';

export type SourceFile = Extract<StagingResponse, { kind: 'source' }>;
export type SourceTarget = ReturnType<typeof targetFile> & { branch: string | null };
type Client = Pick<GitClient, 'staging' | 'changes'>;
type Snapshot = SourceTarget['snapshot'];

const CHANGED = 'client.projectBrowser.thisFileChangedElsewhereCopyYourEditsBeforeReloadingIt';
const UNAVAILABLE = 'client.gitStaging.sourceUnavailable';
const SAVE_DELAY = 600;

export async function readSource(client: Client, { root, snapshot }: SourceTarget) {
  const result = await client.staging?.(root, { action: 'source', ...snapshot });
  if (result?.kind !== 'source') throw new Error(UNAVAILABLE);
  return result;
}

/** Older hosts return only a success flag. Never adopt a newer revision without checking its contents. */
async function reread(client: Client, target: SourceTarget, saved: string) {
  const { root, branch, snapshot } = target;
  const state = await client.changes(root);
  const owner = state.workspaces?.find(item => item.root === root) ?? state;
  const file = owner.files.find(item => item.path === snapshot.file.path);
  if (owner.root !== root || owner.head !== snapshot.head || owner.branch !== branch
    || !file || file.conflict || file.submodule) {
    throw new Error(CHANGED);
  }
  const next = { head: owner.head, file: { path: file.path, version: file.version } };
  const source = await readSource(client, { root, branch, snapshot: next });
  if (source.readOnly || source.text !== saved) throw new Error(CHANGED);
  return { snapshot: next, revision: source.revision };
}

export type SaveState = 'clean' | 'dirty' | 'saving' | 'saved' | 'failed';
type Status = { state: SaveState; error?: unknown };

/** One writer per open document. Its baseline is the last acknowledged text, never a refreshed Git row. */
export class SourceDraft {
  private baseline: string;
  private draft: string;
  private guard?: { snapshot: Snapshot; revision: string };
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<boolean>;
  private composing = false;
  private connected = true;
  private status: Status = { state: 'clean' };
  private listeners = new Set<() => void>();
  readonly newline: string;
  wrote = false;

  constructor(private client: Client, private target: SourceTarget, readonly file: SourceFile) {
    this.baseline = this.draft = file.text;
    this.newline = file.text.includes('\r\n') && !/(^|[^\r])\n/.test(file.text) ? '\r\n' : '\n';
    this.guard = { snapshot: target.snapshot, revision: file.revision };
  }

  get dirty() { return this.baseline !== this.draft; }
  get text() { return this.draft; }
  snapshot = () => this.status;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(state: SaveState, error?: unknown) {
    if (state === this.status.state && error === this.status.error) return;
    this.status = { state, error };
    this.listeners.forEach(notify => notify());
  }

  private schedule() {
    clearTimeout(this.timer);
    if (this.pending) return;
    if (!this.dirty) return this.publish(this.wrote ? 'saved' : 'clean');
    if (this.status.state === 'failed') return;
    this.publish('dirty');
    if (this.connected && !this.composing) this.timer = setTimeout(() => this.save(), SAVE_DELAY);
  }

  update = (text: string) => {
    if (this.file.readOnly || this.draft === text) return;
    this.draft = text;
    this.schedule();
  };

  composition(active: boolean) {
    this.composing = active;
    this.schedule();
  }

  connect(connected: boolean) {
    if (this.connected === connected) return;
    this.connected = connected;
    this.schedule();
  }

  discard() {
    if (this.pending) return false;
    clearTimeout(this.timer);
    this.draft = this.baseline;
    this.schedule();
    return true;
  }

  private async write(text: string) {
    const { root } = this.target;
    const { snapshot, revision } = this.guard ?? await reread(this.client, this.target, this.baseline);
    if (!this.connected) throw new Error('client.git.connectToYourComputerToUseGit');
    const result = await this.client.staging?.(root, { action: 'save', ...snapshot, revision, text });
    if (result?.kind !== 'done') throw new Error('client.gitStaging.unavailable');
    const saved = result.saved;
    this.guard = saved ? {
      snapshot: { head: snapshot.head, file: { path: snapshot.file.path, version: saved.version } },
      revision: saved.revision,
    } : undefined;
    this.baseline = text;
    this.wrote = true;
  }

  private save() {
    if (this.pending) return this.pending;
    clearTimeout(this.timer);
    this.pending = this.write(this.draft).then(() => {
      this.pending = undefined;
      this.schedule();
      return true;
    }, error => {
      this.pending = undefined;
      this.publish('failed', error);
      return false;
    });
    this.publish('saving');
    return this.pending;
  }

  /** Navigation waits for edits made during a write. A failed request needs an explicit retry. */
  async flush(retry = false): Promise<boolean> {
    while (this.pending || this.dirty) {
      if (!this.connected || this.composing || (!retry && this.status.state === 'failed')) return false;
      if (!await this.save()) return false;
    }
    return true;
  }
}
