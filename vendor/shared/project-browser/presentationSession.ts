import { fromByteArray } from 'base64-js';
import type { PresentationSnapshot } from '../file-preview/office/presentationProtocol';
import { checkPresentationCopy } from '../presentation/files';
import { projectSaveError } from './fileTransfer';

/** Serializable state survives a WebView restart. The active frame owns any newer edits. */
export interface PresentationDraft {
  data?: string;
  /** Distinguishes edited packages from original bytes, including in other panes. */
  checkpoint?: number;
  dirty: boolean;
  pending?: boolean;
  copyOnly: boolean;
}
export interface PresentationView {
  getSnapshot(): Promise<PresentationSnapshot>;
  save(): Promise<boolean>;
}

type Publish = (draft: PresentationDraft, error?: string) => void;
type Write = (data: string, copy?: () => Promise<boolean>) => Promise<boolean>;

/** One writer per project file. Other panes read its last complete PPTX checkpoint. */
export class ProjectPresentation {
  private editor?: PresentationView;
  private version = 0;
  private flushing?: Promise<boolean>;

  constructor(private draft: PresentationDraft, private publish: Publish, private write: Write) {}

  get current() { return this.draft; }
  owns(view: PresentationView) { return this.editor === view; }
  get editing() { return !!this.editor; }

  private update(change: Partial<PresentationDraft>, error?: string) {
    this.draft = { ...this.draft, ...change };
    this.publish(this.draft, error);
  }

  attach(view: PresentationView) {
    if (this.editor && this.editor !== view) return false;
    this.editor = view;
    this.update({});
    return true;
  }

  detach(view: PresentationView) {
    if (!this.owns(view)) return;
    this.editor = undefined;
    this.version++;
    // A dead frame cannot serialize a live edit. Keep the last complete draft, flag interrupted edits.
    if (this.draft.pending) this.update({ pending: false }, projectSaveError);
    else this.update({});
  }

  changed(view: PresentationView, dirty: boolean) {
    if (!dirty || !this.owns(view)) return;
    this.version++;
    if (!this.draft.pending) this.update({ dirty: true, pending: true });
  }

  private async checkpoint(view: PresentationView, retry = true): Promise<boolean> {
    const version = this.version;
    try {
      const { content, keepOriginal } = await view.getSnapshot();
      if (!this.owns(view)) return false;
      if (!this.draft.pending) return true;
      checkPresentationCopy(content);
      const pending = version !== this.version;
      this.update({ data: fromByteArray(content), pending, checkpoint: (this.draft.checkpoint ?? 0) + 1,
        copyOnly: this.draft.copyOnly || keepOriginal });
      // Blurring a live text box can commit one more change while a checkpoint is being requested.
      return pending && retry ? this.checkpoint(view, false) : !pending;
    } catch {
      if (this.owns(view)) this.update({}, projectSaveError);
      return false;
    }
  }

  flush = (): Promise<boolean> => {
    if (!this.editor || !this.draft.pending) return Promise.resolve(!this.draft.pending);
    this.flushing ??= this.checkpoint(this.editor).finally(() => { this.flushing = undefined; });
    return this.flushing;
  };

  /** Save requests from a closing tab or the application shortcut take the same route as the toolbar. */
  save = async () => {
    if (this.editor) return this.editor.save();
    // A restored, inactive tab may be closed before its editor is mounted again.
    const { data, dirty, pending, checkpoint, copyOnly } = this.draft;
    if (!data || !dirty || pending || !checkpoint || copyOnly) return false;
    const version = this.version;
    if (!await this.write(data) || this.version !== version) return false;
    this.update({ dirty: false });
    return true;
  };

  async saveFrom(view: PresentationView, bytes: Uint8Array, copy?: () => Promise<boolean>) {
    if (!this.owns(view) || (!copy && this.draft.copyOnly)) return false;
    checkPresentationCopy(bytes);
    const version = this.version;
    const data = fromByteArray(bytes);
    const saved = await this.write(data, copy);
    if (saved && version === this.version && this.owns(view)) {
      this.update({ data, dirty: false, pending: false, checkpoint: (this.draft.checkpoint ?? 0) + 1 });
    }
    return saved;
  }
}
