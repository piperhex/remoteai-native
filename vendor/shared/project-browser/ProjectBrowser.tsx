import { remoteErrorText } from '../localization/errors';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type CSSProperties } from 'react';
import type { ProjectBrowserClient } from './protocol';
import { ProjectTree, type BrowserTranslate, type ProjectTreeOptions } from './ProjectTree';
import { ProjectEditorWorkspace } from './ProjectEditorWorkspace';
import { isDirty, type DocumentsSnapshot } from './documents';
import { AutoSaveSettings } from './AutoSaveSettings';
import { useBrowserPreferences } from './useBrowserPreferences';
import { useAutoSave } from './useAutoSave';
import type { BrowserPreferences } from './preferences';
import { useProjectDocument } from './useProjectDocument';
import { useTreeResize } from './useTreeResize';
import { PendingChanges } from './PendingChanges';
import { useTabActions } from './useTabActions';
import { TreeActionDialog } from './TreeActionDialog';
import './projectBrowser.css';
import type { BrowserHost } from './entryActions';
import './treeActions.css';
import './editorWorkspace.css';
import type { ProjectPreviewRenderer } from './preview';
import { BrowserFullscreenButton, BrowserFullscreenContext, useBrowserFullscreen } from './browserFullscreen';
import { usePresentationRequest } from '../chat/projectPresentation';
import { projectIdentity } from '../chat/projectPaths';
import { isPresentation } from '../file-preview/office/format';
import { FileTimelineContext, type FileTimelineTarget } from './fileHistory';
import { FileHistoryDialog } from './FileHistoryDialog';

export interface ProjectBrowserHandle {
  requestClose: () => void; saveActive: () => void; snapshot: () => DocumentsSnapshot;
  openFile: (path: string) => void;
  flushEditors: () => Promise<boolean>;
}
interface Props {
  client: ProjectBrowserClient; cwd: string; connected: boolean; t: BrowserTranslate; onClose: () => void;
  preferences?: BrowserPreferences;
  host: BrowserHost;
  initialSnapshot?: DocumentsSnapshot;
  initialPresentation?: string;
  onSnapshot?: (snapshot: DocumentsSnapshot) => void;
  treeOptions?: ProjectTreeOptions;
  renderPreview?: ProjectPreviewRenderer;
  runScripts?: boolean;
  active?: boolean;
  onFullscreenChange?: (active: boolean) => void;
}

export const ProjectBrowser = forwardRef<ProjectBrowserHandle, Props>(function ProjectBrowser(
  { client, cwd, connected, t, onClose, preferences: suppliedPreferences, initialSnapshot, host: actionsHost,
    treeOptions, renderPreview, onSnapshot, runScripts, active = true, onFullscreenChange, initialPresentation }, ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const [historyTarget, openHistory] = useState<FileTimelineTarget>();
  const history = client.timeline && connected && active
    ? { cwd, client: client.timeline, open: openHistory } : undefined;
  useEffect(() => { openHistory(undefined); }, [cwd, client, connected, active]);
  const fullscreen = useBrowserFullscreen({ host, visible: active, onChange: onFullscreenChange });
  const file = useProjectDocument(client, cwd, initialSnapshot);
  useEffect(() => {
    if (!onSnapshot) return;
    const publish = () => onSnapshot(file.store.getSnapshot());
    publish();
    return file.store.subscribe(publish);
  }, [file.store, onSnapshot]);
  const split = useTreeResize(host);
  const [showFile, setShowFile] = useState(!!file.activePath);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const actions = useTabActions({ store: file.store, cwd, connected, host: actionsHost });
  const localPreferences = useBrowserPreferences();
  const preferences = suppliedPreferences ?? localPreferences;
  useAutoSave({ tabs: file.tabs, store: file.store, delay: preferences.delay,
    enabled: connected && !actions.pending && !actions.rename && !file.mutationPath });
  const dirty = file.tabs.some(isDirty);
  useEffect(() => {
    if (!active || (split.narrow && !showFile)) void file.store.flushPresentations();
  }, [active, split.narrow, showFile, file.store]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const checkpoint = () => { if (document.hidden) void file.store.flushPresentations(); };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('visibilitychange', checkpoint);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('visibilitychange', checkpoint);
    };
  }, [dirty, file.store]);
  const choose = (path: string) => {
    // A Windows file URL and the tree can use different case or separators for the same draft.
    const existing = isPresentation(path) && file.tabs.find(tab => projectIdentity(tab.path) === projectIdentity(path));
    setShowFile(true); void file.open(existing ? existing.path : path);
  };
  usePresentationRequest(cwd, active && connected && !file.mutationPath, choose);
  const opened = useRef<string>();
  useEffect(() => {
    if (!initialPresentation || opened.current === initialPresentation
      || !active || !connected || file.mutationPath) return;
    opened.current = initialPresentation;
    choose(initialPresentation);
  }, [initialPresentation, active, connected, file.mutationPath]);
  const save = () => { if (connected && !actions.pending && !actions.rename) void file.save(); };
  useImperativeHandle(ref, () => ({ requestClose: fullscreen.active ? fullscreen.exit : onClose,
    openFile: choose, saveActive: save, snapshot: file.store.getSnapshot, flushEditors: file.store.flushEditors }));
  const pendingPath = actions.pending?.paths[0];
  const pendingTab = file.store.get(pendingPath);
  return <BrowserFullscreenContext.Provider value={fullscreen}>
  <FileTimelineContext.Provider value={history}>
  <div ref={host} className="pf-browser" data-show-file={showFile} data-narrow={split.narrow}
    data-fullscreen={fullscreen.active} onKeyDown={event => {
      if (event.key !== 'Escape' || event.defaultPrevented || !fullscreen.active) return;
      event.preventDefault(); event.stopPropagation(); fullscreen.exit();
    }}
    style={{ '--pf-tree-width': `${split.width}px` } as CSSProperties} onKeyDownCapture={event => {
      if (event.key === 'Escape' && fullscreen.active && event.target instanceof Element
        && !event.defaultPrevented && !event.target.closest('[role=menu], [role=alertdialog]')
        && event.target.closest('.cm-editor')
        && !event.target.closest('.cm-editor')?.querySelector('.cm-search')) {
        event.preventDefault(); event.stopPropagation(); fullscreen.exit(); return;
      }
      if (event.altKey || !(event.ctrlKey || event.metaKey) || actions.rename || actions.pending) return;
      if (event.key.toLowerCase() === 's') { event.preventDefault(); event.stopPropagation(); save(); }
      if (event.ctrlKey && event.key === 'F4' && file.activePath) {
        event.preventDefault(); event.stopPropagation();
        actions.close({ groupId: file.activeGroupId, path: file.activePath });
      }
    }}>
    {!connected && <p className="pf-connection" role="status">{t("client.projectBrowser.disconnectedReconnectToContinue")}</p>}
    <div className="pf-browser-layout">
      <ProjectTree client={client} cwd={treeOptions?.root ?? cwd} connected={connected}
        selected={file.activePath} choose={choose} t={t} host={actionsHost} documents={file.store} options={treeOptions} />
      <div className="pf-splitter" role="separator" tabIndex={0} aria-orientation="vertical"
        aria-label={t("client.projectBrowser.resizeFileTree")} aria-valuemin={split.minimum} aria-valuemax={split.maximum}
        aria-valuenow={split.width} {...split.handle} />
      <section className="pf-file" aria-label={t("client.projectBrowser.filePreview")}>
        {settingsOpen && <div className="pf-settings"><AutoSaveSettings preferences={preferences} t={t} /></div>}
        <ProjectEditorWorkspace narrow={split.narrow} options={{ store: file.store, connected, t, actions,
          runScripts: runScripts ?? !!actionsHost.openTerminal,
          blame: client.blame ? (path, revision, window) =>
            client.blame!({ cwd, path, revision, ...(window && { window }) }) : undefined,
          renderPreview,
          quoteSelection: actionsHost.quoteSelection,
          back: () => setShowFile(false), settings: () => setSettingsOpen(!settingsOpen), settingsOpen }} />
      </section>
    </div>
    {history && historyTarget && <FileHistoryDialog history={history} target={historyTarget} t={t}
      close={() => openHistory(undefined)} />}
    {fullscreen.active && !showFile && <div className="pf-tree-fullscreen"><BrowserFullscreenButton t={t} /></div>}
    {actions.feedback && <p className="pf-feedback" role="status">{remoteErrorText(actions.feedback)}</p>}
    {actions.error && !actions.rename && <p className="pf-feedback" role="alert">{remoteErrorText(actions.error)}</p>}
    {pendingPath && <PendingChanges saving={pendingTab?.saving ?? false} connected={connected}
      error={pendingTab?.error ?? ''} path={pendingPath} t={t} cancel={actions.cancelPending}
      discard={actions.discard} save={() => { void actions.savePending(); }} />}
    {actions.rename && <TreeActionDialog prompt={actions.rename} busy={actions.busy} connected={connected}
      error={actions.error} confirm={name => { void actions.confirmRename(name); }} cancel={actions.cancelRename} t={t} />}
  </div></FileTimelineContext.Provider></BrowserFullscreenContext.Provider>;
});
