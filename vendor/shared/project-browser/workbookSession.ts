import { fromByteArray, toByteArray } from 'base64-js';
import { isPackage } from '../workbooks/model';
import type { EditorCommand, EditorEvent, EditorSnapshot } from '../workbooks/protocol';
import { projectSaveError, projectWorkbookLimit } from './fileTransfer';

/** One serializable checkpoint per project tab, even when it appears in several panes. */
export interface WorkbookDraft {
  data: string;
  sheet?: number;
  dirty: boolean;
  pending?: boolean;
  editing?: boolean;
}

type Frame = {
  key: string;
  name: string;
  send: (command: EditorCommand) => void;
  revision: number;
  enabled: boolean;
  writable: boolean;
  save: () => void;
  fail: () => void;
  opening?: ReturnType<typeof setTimeout>;
};
type Flush = { id: number; result: Promise<boolean>; done: (ok: boolean) => void };
type Event = Exclude<EditorEvent, { type: 'ready' }>;
const importTimeout = 60_000;
const flushTimeout = 45_000;
let sequence = 0;

/** Frames never own the file path, server revision or save policy. During an edit the other panes
 * wait for a complete checkpoint before accepting further input on the shared workbook. */
export class ProjectWorkbook {
  private frames = new Set<Frame>();
  private writer?: Frame;
  private flushing?: Flush;
  private checkpoint?: { key: string; revision: number };

  constructor(private draft: WorkbookDraft, private readonly readOnly: boolean,
    private readonly publish: (draft: WorkbookDraft, error?: string) => void) {}

  private change(changes: Partial<WorkbookDraft>, error?: string) {
    this.draft = { ...this.draft, ...changes };
    this.publish(this.draft, error);
  }

  private open(frame: Frame) {
    frame.key = 'project-' + ++sequence;
    frame.revision = 0;
    frame.writable = !this.readOnly;
    clearTimeout(frame.opening);
    frame.opening = setTimeout(frame.fail, importTimeout);
    frame.send({ type: 'open', name: frame.name, key: frame.key, bytes: toByteArray(this.draft.data),
      sheet: this.draft.sheet, project: true, preview: this.readOnly ? 'embedded' : undefined });
    this.access(frame);
  }

  private access(frame: Frame) {
    const enabled = !this.readOnly && frame.enabled && (!this.writer || this.writer === frame);
    if (enabled === frame.writable) return;
    frame.writable = enabled;
    frame.send({ type: 'editable', key: frame.key, enabled });
  }

  private own(frame?: Frame) {
    if (this.writer === frame) return;
    this.writer = frame;
    this.frames.forEach(other => this.access(other));
  }

  private finish(ok: boolean) {
    this.flushing?.done(ok);
    this.flushing = undefined;
    if (!this.draft.pending && !this.draft.editing) this.own();
  }

  private failSave(error = projectSaveError) {
    this.change({}, error);
    this.finish(false);
  }

  /** Manual save and close commit a live formula edit before consulting the serialized draft. */
  flush = () => {
    const frame = this.writer;
    if (!frame) return Promise.resolve(!this.draft.pending && !this.draft.editing);
    if (this.flushing) return this.flushing.result;
    const id = ++sequence;
    let done!: (ok: boolean) => void;
    const result = new Promise<boolean>(resolve => { done = resolve; });
    const timer = setTimeout(() => this.failSave(), flushTimeout);
    this.flushing = { id, result, done: ok => { clearTimeout(timer); done(ok); } };
    try { frame.send({ type: 'flush', key: frame.key, request: id }); }
    catch { this.failSave(); }
    return result;
  };

  async prepareSave() {
    if (!await this.flush()) return;
    const { data, dirty } = this.draft;
    if (!dirty) return;
    const checkpoint = this.checkpoint;
    return { data, saved: () => {
      // A delayed acknowledgement only covers the model that produced this upload.
      if (checkpoint) {
        const frame = [...this.frames].find(view => view.key === checkpoint.key);
        frame?.send({ type: 'saved', ...checkpoint });
      }
      if (this.checkpoint === checkpoint) this.change({ dirty: false });
    } };
  }

  private snapshot(frame: Frame, message: EditorSnapshot) {
    const { bytes, revision, sheet, request } = message;
    if (bytes && revision > frame.revision) {
      if (bytes.length > projectWorkbookLimit || !isPackage(bytes)) return this.failSave();
      frame.revision = revision;
      this.checkpoint = { key: frame.key, revision };
      this.change({ data: fromByteArray(bytes), sheet, dirty: true, pending: false });
      for (const peer of this.frames) if (peer !== frame) this.open(peer);
    }
    if (request !== undefined && this.flushing?.id === request) {
      this.finish(!this.draft.pending && !this.draft.editing);
    }
    if (!this.draft.pending && !this.draft.editing && !this.flushing) this.own();
  }

  private receive(frame: Frame, message: Event) {
    if (!this.frames.has(frame) || message.key !== frame.key) return;
    if (message.type === 'opened') return clearTimeout(frame.opening);
    if (message.type === 'failed' && message.reason === 'importFailed') return frame.fail();
    if (this.readOnly) return;
    if (message.type === 'action') {
      if (message.action === 'save' && frame.enabled) frame.save();
      return;
    }
    if (this.writer && this.writer !== frame) return;
    switch (message.type) {
      case 'failed':
        return this.failSave(message.reason === 'blocked' ? 'client.workbooks.blocked' : projectSaveError);
      case 'draft':
        if (message.editing) this.own(frame);
        this.change({ editing: message.editing });
        if (!message.editing && !this.draft.pending && !this.flushing) this.own();
        return;
      case 'dirty':
        this.own(frame);
        return this.change({ pending: true, editing: false });
      case 'snapshot':
        return this.snapshot(frame, message);
    }
  }

  private detach(frame: Frame) {
    clearTimeout(frame.opening);
    this.frames.delete(frame);
    if (this.writer !== frame) return;
    // Only a complete checkpoint survives a lost frame. Never leave the surviving pane waiting for it.
    if (this.draft.pending || this.draft.editing) this.change({ pending: false, editing: false }, projectSaveError);
    this.finish(false);
  }

  view(name: string, save: () => void, unavailable?: () => void) {
    const fail = () => {
      clearTimeout(frame.opening);
      this.change({}, 'client.workbooks.importFailed');
      unavailable?.();
    };
    const frame: Frame = { name, save, fail, key: '', revision: 0, enabled: true, writable: false, send: () => {} };
    const library = {
      current: { name },
      attach: (send: Frame['send']) => {
        frame.send = send;
        this.frames.add(frame);
        this.open(frame);
        return () => this.detach(frame);
      },
      flush: this.flush,
      editorUnavailable: fail,
      editorFailed: fail,
    };
    const enable = (enabled: boolean) => {
      frame.enabled = enabled;
      if (this.frames.has(frame)) this.access(frame);
    };
    return { library, current: library.current, enable, receive: (event: Event) => this.receive(frame, event) };
  }
}
