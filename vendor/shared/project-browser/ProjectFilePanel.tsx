import { remoteErrorText } from '../localization/errors';
import { useState } from 'react';
import { FileSearch } from 'lucide-react';
import { ProjectWindowNavigation } from './ProjectWindowNavigation';
import { ProjectEditor } from './ProjectEditor';
import { WorkbookEditor } from './WorkbookEditor';
import { ProjectWorkbookEditor } from './ProjectWorkbookEditor';
import type { ProjectWorkbook } from './workbookSession';
import type { ProjectPresentation } from './presentationSession';
import type { CellEdit } from './workbook';
import { isDirty, type DocumentTab } from './documents';
import type { BrowserTranslate } from './ProjectTree';
import type { BrowserHost } from './entryActions';
import type { ProjectPreviewRenderer } from './preview';
import type { EditorPaneOptions } from './ProjectEditorPane';

export function ProjectFilePanel({ tab, active, connected, edit, editCell, save, t, quoteSelection, renderPreview, openFile,
  prepareScript, blame, page, workbook, presentation }: {
  tab: DocumentTab; active: boolean; connected: boolean; edit: (text: string) => void;
  editCell: (cell: CellEdit) => void;
  workbook?: ProjectWorkbook;
  presentation?: ProjectPresentation;
  save: () => void; t: BrowserTranslate;
  quoteSelection?: BrowserHost['quoteSelection'];
  renderPreview?: ProjectPreviewRenderer;
  openFile: (path: string) => void;
  prepareScript?: () => Promise<boolean>;
  blame?: EditorPaneOptions['blame'];
  page: (direction: 'previous' | 'next' | 'first' | 'last') => void;
}) {
  const document = tab.document;
  const [annotations, setAnnotations] = useState(false);
  const filename = tab.path.split(/[\\/]/).at(-1);
  const editor = document?.kind === 'text' && <ProjectEditor key={tab.editorVersion} path={document.path}
    text={tab.text} bounded={document.bounded} windowed={!!document.window}
    readOnly={document.readOnly || !connected || tab.loading}
    onChange={edit} save={save} t={t} quoteSelection={active ? quoteSelection : undefined}
    prepareScript={document.window ? undefined : prepareScript} blame={blame ? {
      read: revision => blame(document.path, revision, document.window), pageOffset: document.window?.offset,
      enabled: annotations, setEnabled: setAnnotations,
      text: document.text ?? '', revision: document.revision,
      connected } : undefined} />;
  function preview() {
    if (!document || document.window) return;
    if (workbook) return <ProjectWorkbookEditor key={tab.editorVersion} session={workbook} name={filename ?? tab.path}
      disabled={!connected || tab.loading} active={active} save={save} />;
    if (document.kind === 'workbook' && document.sheets?.length) {
      return <WorkbookEditor key={tab.editorVersion} tab={tab} edit={editCell} t={t}
        disabled={document.readOnly || !connected || tab.loading} />;
    }
    return renderPreview?.({ document, text: tab.text, active, connected, editor, openFile, presentation,
      editorVersion: tab.editorVersion });
  }
  return <div className="pf-file-panel" role="tabpanel" aria-label={filename} hidden={!active}>
    {tab.error && <div className="pf-feedback" role="alert">{remoteErrorText(tab.error)}</div>}
    {tab.loading && <p className="pf-feedback" role="status">{t("client.projectBrowser.loading")}</p>}
    {document?.window && <ProjectWindowNavigation document={document} t={t} page={page}
      disabled={!connected || tab.loading || tab.saving} />}
    {preview() || <>{editor}
    {document?.kind === 'image' && <div className="pf-image"><img src={document.image} alt={filename} /></div>}
    {document && ['binary', 'large'].includes(document.kind) && <div className="pf-empty">
      <FileSearch size={36} /><p>{t(document.kind === 'large'
        ? "client.projectBrowser.largeImagePreview" : "client.projectBrowser.previewIsNotAvailableForThisFile")}</p></div>}</>}
    {document && <footer className="pf-status" role="status">
      <span>{Math.max(1, Math.ceil(document.size / 1024))} KB</span>
      <span>{t(fileStatus(tab))}</span>
    </footer>}
  </div>;
}

function fileStatus(tab: DocumentTab) {
  if (isDirty(tab)) return 'client.projectBrowser.unsaved';
  if (tab.document?.readOnly || tab.presentation?.copyOnly) return 'client.projectBrowser.readOnly';
  return tab.saved ? 'client.configHelp.saved' : 'client.projectBrowser.editable';
}
