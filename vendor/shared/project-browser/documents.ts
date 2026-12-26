import type { ProjectBrowserClient, ProjectDocument, ProjectWindowRequest } from './protocol';
import { browserError } from './useProjectTree';
import { projectRequestToken } from './requestToken';
import { differs, lockedCell, type CellEdit } from './workbook';
import { ProjectWorkbook, type WorkbookDraft } from './workbookSession';
import { ProjectPresentation, type PresentationDraft } from './presentationSession';
import { isPresentation } from '../file-preview/office/format';
import { projectSaveError } from './fileTransfer';
import { normalizedPath, withinPath, type EntryRequest } from './entryActions';
import { editorGroups, editorLayoutIds, emptyGroup, mapEditorGroups, rebaseGroupPaths, removeGroupPaths,
  resizeEditorSplit, splitEditorGroup, type EditorLayout, type SplitDirection } from './editorGroups';

export interface DocumentTab {
  edits?: CellEdit[];
  workbook?: WorkbookDraft;
  presentation?: PresentationDraft;
  path: string;
  document?: ProjectDocument;
  text: string;
  loading: boolean;
  saving: boolean;
  error: string;
  saved: boolean;
  editorVersion: number;
  editedAt: number;
}

export function isDirty(tab: DocumentTab) {
  if (tab.presentation) return tab.presentation.dirty;
  if (tab.document?.kind === 'workbook') {
    return !!(tab.workbook?.dirty || tab.workbook?.pending || tab.workbook?.editing || tab.edits?.length);
  }
  return tab.document?.kind === 'text' && tab.text !== tab.document.text;
}
export const canSave = (tab: DocumentTab) =>
  isDirty(tab) && !tab.loading && !tab.saving && !tab.document?.readOnly;

export interface DocumentsSnapshot {
  tabs: DocumentTab[]; activePath?: string; mutationPath?: string;
  layout?: EditorLayout; activeGroupId?: string;
}
interface WorkspaceSnapshot extends DocumentsSnapshot { layout: EditorLayout; activeGroupId: string }
interface EntryMutation { request: EntryRequest; path: string; failed?: boolean }

function restoreTab(tab: DocumentTab): DocumentTab {
  if (tab.presentation?.pending) return { ...tab, saving: false, saved: false, error: tab.error || projectSaveError,
    presentation: { ...tab.presentation, pending: false } };
  const { workbook } = tab;
  if (!workbook?.pending && !workbook?.editing) return { ...tab, saving: false };
  // An interrupted WebView cannot finish serializing its live input. Retain the last complete draft.
  return { ...tab, saving: false, saved: false, error: tab.error || projectSaveError,
    workbook: { ...workbook, pending: false, editing: false } };
}

/** Owns independent drafts and request identities for one project browser. */
export class ProjectDocuments {
  private snapshot: WorkspaceSnapshot = { tabs: [], layout: emptyGroup(), activeGroupId: 'main' };
  private listeners = new Set<() => void>();
  private entryListeners = new Set<(change: EntryMutation) => Promise<void>>();
  private reads = new Map<string, AbortController>();
  private workbooks = new Map<string, ProjectWorkbook>();
  private presentations = new Map<string, ProjectPresentation>();

  constructor(private client: ProjectBrowserClient, private cwd: string, initial?: DocumentsSnapshot) {
    if (initial) this.snapshot = {
      ...initial, mutationPath: undefined, tabs: initial.tabs.map(restoreTab),
      layout: initial.layout ?? { ...emptyGroup(), paths: initial.tabs.map(tab => tab.path),
        activePath: initial.activePath },
      activeGroupId: initial.activeGroupId ?? 'main',
    };
  }

  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  subscribeEntries = (listener: (change: EntryMutation) => Promise<void>) => {
    this.entryListeners.add(listener);
    return () => { this.entryListeners.delete(listener); };
  };
  private publish(snapshot: WorkspaceSnapshot) {
    const groups = editorGroups(snapshot.layout);
    const active = groups.find(group => group.id === snapshot.activeGroupId) ?? groups[0];
    this.snapshot = { ...snapshot, activeGroupId: active.id, activePath: active.activePath };
    this.listeners.forEach(listener => listener());
  }
  private update(path: string, changes: Partial<DocumentTab>) {
    this.publish({ ...this.snapshot,
      tabs: this.snapshot.tabs.map(tab => tab.path === path ? { ...tab, ...changes } : tab) });
  }
  get = (path?: string) => this.snapshot.tabs.find(tab => tab.path === path);
  workbook = (path: string) => {
    const tab = this.get(path);
    if (!tab?.workbook || !tab.document) return;
    const existing = this.workbooks.get(path);
    if (existing) return existing;
    const session = new ProjectWorkbook(tab.workbook, tab.document.readOnly, (workbook, error) => {
      if (this.workbooks.get(path) !== session) return;
      this.update(path, { workbook, ...(error ? { error } : {}),
        ...(workbook.pending || workbook.editing ? { editedAt: Date.now(), saved: false } : {}) });
    });
    this.workbooks.set(path, session);
    return session;
  };
  presentation = (path: string) => {
    const tab = this.get(path);
    if (!tab?.presentation) return;
    const existing = this.presentations.get(path);
    if (existing) return existing;
    const session: ProjectPresentation = new ProjectPresentation(tab.presentation, (presentation, error) => {
      if (this.presentations.get(path) !== session) return;
      this.update(path, { presentation, ...(error ? { error } : {}), ...(presentation.dirty ? { saved: false } : {}) });
    }, (data, copy) => this.presentations.get(path) === session
      ? this.savePresentation(path, data, copy) : Promise.resolve(false));
    this.presentations.set(path, session);
    return session;
  };
  flushPresentations = async () => {
    const results = await Promise.all([...this.presentations.values()].map(session => session.flush()));
    return results.every(Boolean);
  };
  flushEditors = async () => {
    const results = await Promise.all([this.flushPresentations(),
      ...[...this.workbooks.values()].map(session => session.flush())]);
    return results.every(Boolean);
  };
  resumeReads = () => {
    for (const tab of this.snapshot.tabs) {
      const needsRead = tab.loading || (!tab.document && !tab.error);
      if (needsRead && !this.reads.has(tab.path)) void this.reload(tab.path);
    }
  };
  focusGroup = (groupId: string) => {
    if (groupId !== this.snapshot.activeGroupId) this.publish({ ...this.snapshot, activeGroupId: groupId });
  };
  select = (path: string, groupId = this.snapshot.activeGroupId) => {
    if (!this.get(path)) return;
    const layout = mapEditorGroups(this.snapshot.layout, group => group.id !== groupId ? group : {
      ...group, paths: group.paths.includes(path) ? group.paths : [...group.paths, path], activePath: path,
    });
    this.publish({ ...this.snapshot, layout, activeGroupId: groupId });
  };
  open = async (path: string, groupId = this.snapshot.activeGroupId) => {
    if (this.snapshot.mutationPath) return;
    const existing = this.get(path);
    if (existing) {
      this.select(path, groupId);
      if (!existing.document && !existing.loading) await this.reload(path);
      return;
    }
    const tab: DocumentTab = { path, text: '', loading: true, saving: false, error: '', saved: false,
      editorVersion: 0, editedAt: 0 };
    this.publish({ ...this.snapshot, tabs: [...this.snapshot.tabs, tab] });
    this.select(path, groupId);
    await this.reload(path);
  };
  private release(document?: ProjectDocument) {
    if (document?.window) void this.client.release?.({ cwd: this.cwd, path: document.path,
      window: document.window }).catch(() => console.warn('Project view cleanup deferred until session expiry'));
  }
  page = async (path: string, direction: 'previous' | 'next' | 'first' | 'last') => {
    const tab = this.get(path);
    const window = tab?.document?.window;
    if (!tab || !window || tab.loading || tab.saving) return;
    const offsets = { previous: window.previous, next: window.end, first: 0,
      last: Math.max(0, tab.document!.size - 64 * 1024) };
    await this.reload(path, { token: window.token, offset: offsets[direction],
      ...(direction === 'previous' ? { end: window.offset } : {}) });
  };
  reload = async (path: string, window?: ProjectWindowRequest) => {
    const tab = this.get(path);
    if (!tab || tab.saving || this.snapshot.mutationPath) return;
    this.reads.get(path)?.abort();
    const request = new AbortController();
    this.reads.set(path, request);
    this.update(path, { loading: true, error: '' });
    try {
      const { workbookData, presentationData, ...document } = await this.client.read({ cwd: this.cwd, path,
        ...(window ? { window } : {}) }, request.signal);
      if (this.reads.get(path) !== request) return;
      if (!window) this.release(tab.document);
      this.workbooks.delete(path);
      this.presentations.delete(path);
      const workbook = document.kind === 'workbook' && workbookData ? { data: workbookData, dirty: false } : undefined;
      const presentation = isPresentation(document.path) ? { data: presentationData, dirty: false,
        copyOnly: document.kind !== 'presentation' || document.readOnly || !presentationData
          || !this.client.savePresentation || !/\.pptx$/i.test(document.path) } : undefined;
      this.update(path, { document, workbook, presentation, edits: undefined, text: document.text ?? '', saved: false,
        editorVersion: tab.editorVersion + 1, editedAt: 0 });
    } catch (failure) {
      if (this.reads.get(path) === request) this.update(path, { error: browserError(failure) });
    } finally {
      if (this.reads.get(path) === request) { this.reads.delete(path); this.update(path, { loading: false }); }
    }
  };
  edit = (path: string, text: string) => {
    const tab = this.get(path);
    if (tab && !tab.loading && !tab.document?.readOnly) this.update(path, { text, saved: false, editedAt: Date.now() });
  };
  private async saveWorkbook(path: string, source: ProjectDocument) {
    const snapshot = await this.workbook(path)?.prepareSave();
    if (!snapshot) return !isDirty(this.get(path)!);
    if (!this.client.saveWorkbook) throw new Error(projectSaveError);
    const document = await this.client.saveWorkbook({ cwd: this.cwd, path: source.path,
      revision: source.revision, workbookData: snapshot.data });
    if (document.kind !== 'workbook' || !document.revision) throw new Error(projectSaveError);
    snapshot.saved();
    this.update(path, { document, saved: true });
    return true;
  }
  private async savePresentation(path: string, presentationData: string, copy?: () => Promise<boolean>) {
    const tab = this.get(path);
    if (!tab?.document || tab.loading || tab.saving || this.snapshot.mutationPath) return false;
    this.update(path, { saving: true, error: '', saved: false });
    try {
      if (copy) return await copy();
      const source = tab.document;
      if (source.kind !== 'presentation' || source.readOnly || !this.client.savePresentation) {
        throw new Error(projectSaveError);
      }
      const document = await this.client.savePresentation({ cwd: this.cwd, path: source.path,
        revision: source.revision, presentationData });
      if (document.kind !== 'presentation' || !document.revision || document.path !== source.path) {
        throw new Error(projectSaveError);
      }
      this.update(path, { document, saved: true });
      return true;
    } catch (failure) {
      this.update(path, { error: browserError(failure) });
      return false;
    } finally { this.update(path, { saving: false }); }
  }
  save = async (path: string): Promise<boolean> => {
    if (this.snapshot.mutationPath) return false;
    const tab = this.get(path);
    if (tab?.presentation && !tab.saving && !tab.loading) return this.presentation(path)?.save() ?? false;
    if (!tab || !canSave(tab) || !tab.document) return false;
    this.update(path, { saving: true, error: '', saved: false });
    try {
      if (tab.document.kind === 'workbook') {
        if (tab.workbook) return await this.saveWorkbook(path, tab.document);
        if (!this.client.saveCells || !tab.edits?.length) return false;
        const document = await this.client.saveCells({ cwd: this.cwd, path: tab.document.path,
          revision: tab.document.revision, edits: tab.edits });
        if (document.kind !== 'workbook' || !document.sheets) throw new Error(projectSaveError);
        const edits = this.get(path)?.edits?.filter(edit => differs(document.sheets!, edit));
        this.update(path, { document, edits, saved: true });
        return true;
      }
      const document = await this.client.save({
        cwd: this.cwd, path: tab.document.path, text: tab.text, revision: tab.document.revision,
        ...(tab.document.window ? { window: tab.document.window } : {}),
      });
      // Saving updates only the baseline; typing and switching tabs may continue during the request.
      this.update(path, { document, saved: true });
      return true;
    } catch (failure) {
      const sheets = tab.document.sheets;
      const edits = sheets ? this.get(path)?.edits?.filter(edit => differs(sheets, edit)) : undefined;
      this.update(path, { error: browserError(failure), edits });
      return false;
    } finally { this.update(path, { saving: false }); }
  };
  editCell = (path: string, edit: CellEdit) => {
    const tab = this.get(path);
    const sheets = tab?.document?.sheets;
    const sheet = sheets?.[edit.sheet];
    if (!tab || tab.loading || tab.document?.readOnly || !sheet || lockedCell(sheet, edit.address)) return;
    const edits = (tab.edits ?? []).filter(e => e.sheet !== edit.sheet || e.address !== edit.address);
    // Retain a revert while saving: the pending write may be installing a different baseline.
    if (tab.saving || differs(sheets!, edit)) edits.push(edit);
    this.update(path, { edits, saved: false, editedAt: Date.now() });
  };
  saveAll = async (paths: string[]) => {
    for (const path of paths) {
      const tab = this.get(path);
      if (tab && isDirty(tab) && !await this.save(path)) return false;
    }
    return paths.every(path => { const tab = this.get(path); return !tab || !isDirty(tab); });
  };
  close = (path: string, groupId = this.snapshot.activeGroupId) => { this.closeTabs(groupId, [path]); };
  closeTabs = (groupId: string, paths: string[]) => {
    if (this.snapshot.mutationPath || paths.some(path => this.get(path)?.saving)) return;
    const layout = removeGroupPaths(this.snapshot.layout, groupId, paths);
    const visible = new Set(editorGroups(layout).flatMap(group => group.paths));
    if (paths.some(path => visible.has(path) && this.needsCheckpoint(path))) {
      void this.flushEditors().then(ok => { if (ok) this.closeTabs(groupId, paths); });
      return;
    }
    for (const path of paths) {
      if (!visible.has(path)) {
        this.workbooks.delete(path);
        this.presentations.delete(path);
        this.reads.get(path)?.abort(); this.reads.delete(path); this.release(this.get(path)?.document);
      }
    }
    this.publish({ ...this.snapshot, layout, tabs: this.snapshot.tabs.filter(tab => visible.has(tab.path)) });
  };
  lastViews = (groupId: string, paths: string[]) => {
    const elsewhere = new Set(editorGroups(this.snapshot.layout).filter(group => group.id !== groupId)
      .flatMap(group => group.paths));
    return paths.filter(path => !elsewhere.has(path));
  };
  private needsCheckpoint(path: string) {
    const tab = this.get(path);
    return tab?.workbook?.editing || tab?.workbook?.pending || tab?.presentation?.pending;
  }
  split = (options: { groupId: string; path: string; direction: SplitDirection; move: boolean }) => {
    if (this.snapshot.mutationPath || !this.get(options.path)) return;
    if ((options.move || this.get(options.path)?.presentation) && this.needsCheckpoint(options.path)) {
      void this.flushEditors().then(ok => { if (ok) this.split(options); });
      return;
    }
    const groups = editorGroups(this.snapshot.layout);
    if (!groups.some(group => group.id === options.groupId && group.paths.includes(options.path))) return;
    const ids = new Set(editorLayoutIds(this.snapshot.layout));
    let next = 1;
    while (ids.has(`group-${next}`) || ids.has(`split-group-${next}`)) next += 1;
    const id = `group-${next}`;
    const layout = splitEditorGroup(this.snapshot.layout, { ...options, id });
    this.publish({ ...this.snapshot, layout, activeGroupId: id });
  };
  resizeSplit = (id: string, ratio: number) => {
    if (!Number.isFinite(ratio)) return;
    this.publish({ ...this.snapshot, layout: resizeEditorSplit(this.snapshot.layout, id,
      Math.max(0.1, Math.min(0.9, ratio))) });
  };

  /** Pause autosave across a tree mutation and rebase all affected drafts together. */
  mutate = async (request: EntryRequest) => {
    if (this.snapshot.mutationPath || this.snapshot.tabs.some(tab => tab.saving || tab.loading)) {
      throw new Error('文件正在读写，请稍后重试。');
    }
    if (request.action === 'rename' && this.get(request.path)?.presentation?.dirty
      && !isPresentation(request.name)) throw new Error('client.projectBrowser.thisFileHasUnsavedChanges');
    if (request.action === 'copy'
      && this.snapshot.tabs.some(tab => withinPath(tab.path, request.path) && isDirty(tab))) {
      throw new Error('请先保存此文件或文件夹中的修改，再复制。');
    }
    this.publish({ ...this.snapshot, mutationPath: request.path });
    try {
      if (request.action === 'rename' || request.action === 'move') {
        for (const [path, session] of this.workbooks) {
          if (withinPath(path, request.path) && !await session.flush()) throw new Error('client.workbooks.blocked');
        }
        for (const [path, session] of this.presentations) {
          if (withinPath(path, request.path) && !await session.flush()) throw new Error(projectSaveError);
        }
      }
      const result = await this.requestMutation(request);
      if (request.action === 'rename' || request.action === 'move' || request.action === 'delete') {
        await this.applyEntryChange(request, result.path);
      }
      await Promise.all([...this.entryListeners].map(listener => listener({ request, path: result.path })));
      return result;
    } finally { this.publish({ ...this.snapshot, mutationPath: undefined }); }
  };
  private async requestMutation(request: EntryRequest) {
    try { return await this.client.mutate(request); }
    catch (failure) {
      if (request.action === 'delete') {
        // Refresh every open tree without discarding drafts or masking the original delete error.
        const change = { request, path: request.path, failed: true };
        await Promise.allSettled([...this.entryListeners].map(async listener => listener(change)));
      }
      throw failure;
    }
  }
  private async applyEntryChange(request: EntryRequest, destination: string) {
    const affected = (path: string) => withinPath(path, request.path);
    const rebase = (path: string) => affected(path)
      ? normalizedPath(destination) + normalizedPath(path).slice(normalizedPath(request.path).length) : path;
    let tabs = this.snapshot.tabs;
    for (const path of this.workbooks.keys()) if (affected(path)) this.workbooks.delete(path);
    for (const path of this.presentations.keys()) if (affected(path)) this.presentations.delete(path);
    const moved = tabs.filter(tab => affected(tab.path) && tab.document?.window);
    for (const tab of moved) this.release(tab.document);
    if (request.action === 'delete') tabs = tabs.filter(tab => !affected(tab.path));
    else tabs = tabs.map(tab => !affected(tab.path) ? tab : {
      ...tab, path: rebase(tab.path),
      document: tab.document ? { ...tab.document, path: rebase(tab.document.path) } : undefined,
    });
    const layout = rebaseGroupPaths(this.snapshot.layout,
      path => request.action === 'delete' && affected(path) ? undefined : rebase(path));
    this.publish({ ...this.snapshot, tabs, layout });
    if (request.action !== 'delete') {
      for (const tab of moved) await this.rebindWindow(tab, rebase(tab.path));
    }
  }
  private async rebindWindow(tab: DocumentTab, path: string) {
    const previous = tab.document!;
    try {
      const document = await this.client.read({ cwd: this.cwd, path,
        window: { ...previous.window!, token: projectRequestToken(), open: true } });
      if (document.revision !== previous.revision) {
        this.release(document);
        throw new Error('client.projectBrowser.thisFileChangedElsewhereCopyYourEditsBeforeReloadingIt');
      }
      // Only the saved baseline changes. An unsaved page survives moving its file or parent folder.
      this.update(path, { document });
    } catch (failure) {
      this.update(path, { error: browserError(failure), document: { ...previous, path, readOnly: true } });
    }
  }
}
