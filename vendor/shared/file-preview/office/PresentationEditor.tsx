import { forwardRef, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronLeft, ChevronRight, Download, LoaderCircle, Redo2, Save, Undo2 } from 'lucide-react';
import { displayText as t } from '../../localization/messages';
import type { OfficeFrameLoader } from './OfficePreview';
import type { PresentationEvent, PresentationSnapshot } from './presentationProtocol';
import { usePresentationFrame } from './usePresentationFrame';
import '../browserFilePreview.css';
import './presentationEditor.css';

type SaveAction = (bytes: Uint8Array) => Promise<boolean>;

export interface PresentationEditorProps {
  name: string;
  fileActions?: ReactNode;
  file: Blob | null;
  active: boolean;
  loadFrame: OfficeFrameLoader;
  onDirty?: (dirty: boolean) => void;
  onSavingChange?: (saving: boolean) => void;
  onSave: SaveAction;
  onSaveCopy?: SaveAction;
  saveCopy?: boolean;
  /** A local import is a separate working copy. The original .ppt is never a write target. */
  convertLegacyImport?: boolean;
  disabledSave?: boolean;
  fontScale?: number;
  initialSlide?: number;
}

export interface PresentationEditorHandle {
  getSnapshot(): Promise<PresentationSnapshot>;
  save(copy?: boolean): Promise<boolean>;
}

function useEditor(props: PresentationEditorProps) {
  const [history, setHistory] = useState<{ undo: boolean; redo: boolean }>();
  const [slides, setSlides] = useState({ page: 1, count: 0 });
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const changeCount = useRef(0);
  const running = useRef<{ copy: boolean; result: Promise<boolean> }>();
  const frame = usePresentationFrame(props, receive);

  function receive(event: PresentationEvent) {
    if (event.type === 'save') { void save(); return; }
    if (event.type === 'slides') return setSlides(event);
    if (event.type !== 'changed' && event.type !== 'loaded') return;
    setHistory({ undo: event.undo, redo: event.redo });
    if (event.type === 'changed') {
      changeCount.current++;
      props.onDirty?.(true);
      setStatus('');
    }
  }

  async function getSnapshot() {
    if (!history || !frame.channel.current) throw new Error('Presentation not ready');
    return frame.channel.current.snapshot();
  }

  async function persist(copy: boolean) {
    const session = frame.channel.current;
    if (!history || !session) return false;
    setSaving(true);
    props.onSavingChange?.(true);
    setStatus('');
    try {
      const snapshot = await getSnapshot();
      if (session !== frame.channel.current) return false;
      if (snapshot.keepOriginal && !copy && !props.saveCopy && !props.convertLegacyImport) {
        setStatus('client.presentations.keepOriginal');
        return false;
      }
      const changes = changeCount.current;
      const write = copy ? props.onSaveCopy : props.onSave;
      if (!await write?.(snapshot.content) || session !== frame.channel.current) return false;
      if (changeCount.current !== changes) return false;
      if (!copy) {
        session.send({ type: 'saved', revision: snapshot.revision });
        props.onDirty?.(false);
      }
      setStatus(copy ? 'client.presentations.copySaved' : 'client.presentations.saved');
      return true;
    } catch {
      setStatus('client.presentations.saveFailed');
      return false;
    } finally {
      setSaving(false);
      props.onSavingChange?.(false);
    }
  }

  function save(copy = false) {
    if (!copy && props.disabledSave) return Promise.resolve(false);
    if (running.current) return running.current.copy === copy ? running.current.result : Promise.resolve(false);
    const result = persist(copy).finally(() => { running.current = undefined; });
    running.current = { copy, result };
    return result;
  }

  return { ...frame, history, slides, saving, save, status, getSnapshot };
}

function Toolbar({ editor, props }: { editor: ReturnType<typeof useEditor>; props: PresentationEditorProps }) {
  const { history, saving, status, save, channel, slides } = editor;
  const saveLabel = t(props.saveCopy ? 'client.presentations.saveAs' : 'client.presentations.save');
  const error = status === 'client.presentations.saveFailed' || status === 'client.presentations.keepOriginal';
  return <div className="presentation-tools">
    <div className="presentation-navigation">
      <button type="button" disabled={slides.page <= 1} aria-label={t('client.mobile.previousPage')}
        onClick={() => channel.current?.send({ type: 'previous' })}><ChevronLeft aria-hidden /></button>
      <span>{slides.count ? slides.page + ' / ' + slides.count : '…'}</span>
      <button type="button" disabled={slides.page >= slides.count} aria-label={t('client.mobile.nextPage')}
        onClick={() => channel.current?.send({ type: 'next' })}><ChevronRight aria-hidden /></button>
    </div>
    <button type="button" disabled={!history?.undo} aria-label={t('client.presentations.undo')}
      title={t('client.presentations.undo')} onClick={() => channel.current?.send({ type: 'undo' })}>
      <Undo2 aria-hidden />
    </button>
    <button type="button" disabled={!history?.redo} aria-label={t('client.presentations.redo')}
      title={t('client.presentations.redo')} onClick={() => channel.current?.send({ type: 'redo' })}>
      <Redo2 aria-hidden />
    </button>
    <span className="presentation-status" role={error ? 'alert' : 'status'}>
      {!error && !!status && <Check aria-hidden />}
      {status && t(status)}
    </span>
    {props.onSaveCopy && !props.saveCopy &&
      <button type="button" disabled={saving || !history} onClick={() => void save(true)}
        aria-label={t('client.presentations.saveCopy')} title={t('client.presentations.saveCopy')}>
        <Download aria-hidden /><span className="presentation-copy-label">{t('client.presentations.saveCopy')}</span>
      </button>}
    <button type="button" disabled={saving || !history || props.disabledSave}
      className="presentation-save" onClick={() => void save()}>
      {saving ? <LoaderCircle aria-hidden /> : <Save aria-hidden />}
      {saving ? t('client.presentations.saving') : saveLabel}
    </button>
    {props.fileActions}
  </div>;
}

/** Keep the same editor and undo stack when the sidebar, app language or theme changes. */
export const PresentationEditor = forwardRef<PresentationEditorHandle, PresentationEditorProps>(
  function PresentationEditor(props, ref) {
    const editor = useEditor(props);
    useImperativeHandle(ref, () => ({ getSnapshot: editor.getSnapshot, save: editor.save }));
    if (editor.invalid) return <p role="alert" className="file-preview-feedback">
      {t('client.presentations.invalid')}
    </p>;
    if (editor.failed) return <div role="alert" className="file-preview-feedback">
      <button type="button" className="office-retry" onClick={editor.restart}>
        {t('client.chat.couldNotLoadSelectToRetry')}
      </button>
    </div>;
    return <div className="presentation-editor" aria-busy={!editor.history}>
      <Toolbar editor={editor} props={props} />
      {!editor.history && <div className="presentation-loading" role="status">{t('client.presentations.opening')}</div>}
      {editor.html && <iframe ref={editor.frame} title={props.name} srcDoc={editor.html} sandbox="allow-scripts"
        referrerPolicy="no-referrer" onLoad={() => void editor.connect()} />}
    </div>;
  },
);
