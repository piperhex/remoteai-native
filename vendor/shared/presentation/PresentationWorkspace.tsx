import { forwardRef, useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from 'react';
import { Sparkles, X } from 'lucide-react';
import type { OfficeFrameLoader } from '../file-preview/office/OfficePreview';
import { PresentationEditor, type PresentationEditorHandle } from '../file-preview/office/PresentationEditor';
import { FileSidebarButton } from '../library/FileSidebarButton';
import type { FileSidebar } from '../library/useFileSidebar';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../localization/interfaceLanguage';
import { displayText as t } from '../localization/messages';
import { BrowserFullscreenButton, BrowserFullscreenContext, useBrowserFullscreen }
  from '../project-browser/browserFullscreen';
import { copyFilename, type OpenPresentation } from './files';
import './presentation.css';

type SaveFile = (name: string, bytes: Uint8Array) => Promise<boolean>;
type Proceed = () => void;

interface Props {
  active: boolean;
  mobile: boolean;
  fontSize?: number;
  fontScale?: number;
  initial: OpenPresentation;
  sidebar?: FileSidebar;
  assistant?: { open: boolean; toggle(): void };
  loadFrame: OfficeFrameLoader;
  saveCopy: SaveFile;
  onSave?: SaveFile;
  onBack(): void;
  editorKey?: number;
  onDirtyChange?(dirty: boolean, name?: string): void;
  onSavingChange?(saving: boolean): void;
}

export interface PresentationHandle {
  back(): void;
  guard(proceed: Proceed): void;
  exportCopy(): void;
  flush(): Promise<boolean>;
}

function ConfirmLeave({ cancel, discard, save }: { cancel: Proceed; discard: Proceed; save?: Proceed }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    if (element.showModal) element.showModal();
    else element.open = true;
    return () => element.close?.();
  }, []);
  const title = t(save ? 'client.presentations.saveChanges' : 'client.presentations.discard');
  return <dialog ref={dialog} aria-label={title} onCancel={cancel}>
    <h2>{title}</h2>
    <p>{t(save ? 'client.presentations.saveChangesHint' : 'client.presentations.discardHint')}</p>
    <div className="presentation-actions">
      <button type="button" onClick={cancel}>{t('client.projectExplorer.cancel')}</button>
      <button className="presentation-discard" type="button" onClick={discard}>
        {t('client.presentations.discardAction')}
      </button>
      {save && <button className="presentation-confirm" type="button" onClick={save}>
        {t('client.presentations.save')}
      </button>}
    </div>
  </dialog>;
}

function useUnloadWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}

function useDocument({ initial, onSave, saveCopy, onDirtyChange, onSavingChange }: Props) {
  const [name, setName] = useState(initial.name);
  const [savedName, setSavedName] = useState(initial.name);
  const [changed, setChanged] = useState(false);
  const [saving, updateSaving] = useState(false);
  function setSaving(value: boolean) {
    updateSaving(value);
    onSavingChange?.(value);
  }
  const dirty = changed || (!!onSave && !!name.trim() && name.trim() !== savedName);
  useUnloadWarning(dirty || saving);
  useEffect(() => { onDirtyChange?.(dirty || saving, name.trim() || savedName); },
    [dirty, saving, name, savedName, onDirtyChange]);
  // A context-menu rename updates the title without replacing the slide editor or its undo history.
  useEffect(() => {
    setSavedName(initial.name);
    setName(initial.name);
  }, [initial.name]);

  const filename = name.trim() || savedName;
  const copy = (bytes: Uint8Array) => saveCopy(filename, bytes);
  async function save(bytes: Uint8Array) {
    if (!onSave) return copy(bytes);
    const target = copyFilename(filename);
    if (!await onSave(target, bytes)) return false;
    setName(target);
    setSavedName(target);
    return true;
  }
  return { name, savedName, dirty, saving, save, copy, setName, setSaving, setChanged };
}

/** One editor per selected document. Layout, theme and title updates must keep the iframe mounted. */
export const PresentationWorkspace = forwardRef<PresentationHandle, Props>(function PresentationWorkspace(props, ref) {
  const { active, initial, mobile, onBack, sidebar, assistant } = props;
  useSyncExternalStore(subscribeInterfaceLanguage, getInterfaceLanguage);
  const doc = useDocument(props);
  const editor = useRef<PresentationEditorHandle>(null);
  const legacyImport = useRef(!!props.onSave && /\.ppt$/i.test(initial.name));
  const [pending, setPending] = useState<Proceed>();
  const visit = useRef(0);
  const host = useRef<HTMLDivElement>(null);
  const expanded = useBrowserFullscreen({ host, visible: active && !mobile });
  useEffect(() => {
    if (!active) setPending(undefined);
    return () => { visit.current++; };
  }, [active]);
  const cancel = () => setPending(undefined);
  function guard(proceed: Proceed) {
    if (doc.saving || !active) return;
    if (pending) return cancel();
    if (doc.dirty) setPending(() => proceed);
    else proceed();
  }
  const back = () => guard(onBack);
  useImperativeHandle(ref, () => ({ back, guard, exportCopy: () => void editor.current?.save(true),
    async flush() {
      if (!active || pending || !props.onSave || !await editor.current?.save()) return false;
      props.onDirtyChange?.(false);
      return true;
    } }));
  async function leave(save: boolean) {
    const token = visit.current;
    cancel();
    if (save && !await editor.current?.save()) return;
    if (visit.current === token) pending?.();
  }

  const closeLabel = t('client.projectBrowser.closeFile');
  const assistantLabel = t('client.discovery.assistant');
  return <div ref={host} role="region" aria-label={t('client.presentations.title')} hidden={!active}
    className="presentation-page" data-open="" data-mobile={mobile} data-fullscreen={expanded.active}
    style={{ fontSize: props.fontSize }} onKeyDown={event => {
      if (event.key === 'Escape' && expanded.active && !pending) expanded.exit();
    }}>
    <div className="presentation-bar">
      {!expanded.active && <FileSidebarButton sidebar={sidebar} backLabel={t('client.mobile.back')} onBack={back} />}
      <input aria-label={t('client.presentations.name')} type="text" value={doc.name} placeholder={doc.savedName}
        disabled={doc.saving} onChange={event => doc.setName(event.currentTarget.value)} maxLength={255}
        onBlur={() => { if (!doc.name.trim()) doc.setName(doc.savedName); }}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
        }}
      />
      {doc.dirty && <span role="status">{t('client.presentations.unsaved')}</span>}
      {assistant && <button type="button" className="presentation-assistant" aria-haspopup="dialog"
        aria-label={assistantLabel} title={assistantLabel} aria-pressed={assistant.open} onClick={assistant.toggle}>
        <Sparkles aria-hidden="true" /><span>{assistantLabel}</span>
      </button>}
      {!mobile && <BrowserFullscreenContext.Provider value={expanded}>
        <BrowserFullscreenButton t={t} />
      </BrowserFullscreenContext.Provider>}
      {sidebar && <button type="button" disabled={doc.saving} title={closeLabel} aria-label={closeLabel}
        onClick={back}><X aria-hidden="true" /></button>}
    </div>
    <PresentationEditor key={props.editorKey} ref={editor} name={doc.savedName} file={initial.file}
      loadFrame={props.loadFrame}
      active={active} fontScale={props.fontScale} onDirty={doc.setChanged} onSavingChange={doc.setSaving}
      convertLegacyImport={legacyImport.current}
      onSave={doc.save} onSaveCopy={props.onSave && doc.copy} saveCopy={!props.onSave} />
    {active && pending && <ConfirmLeave cancel={cancel} discard={() => void leave(false)}
      save={props.onSave && (() => void leave(true))} />}
  </div>;
});
