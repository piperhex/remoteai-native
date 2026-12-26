import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil, ZoomIn, ZoomOut } from 'lucide-react';
import { toByteArray } from 'base64-js';
import { displayText as t } from '../../localization/messages';
import type { ProjectPreviewProps } from '../../project-browser/preview';
import { usePreviewFile } from '../usePreviewFile';
import { useFrameStartup } from '../useFrameStartup';
import type { PreviewLoader } from '../kinds';
import { presentationMime, type OfficeFormat, type OfficeScriptFormat } from './format';
import { PresentationEditor, type PresentationEditorHandle } from './PresentationEditor';
import type { PresentationView } from '../../project-browser/presentationSession';
import '../browserFilePreview.css';
import './office.css';

export type OfficeFrameLoader = (format: OfficeScriptFormat) => Promise<string>;

function StartupError({ retry }: { retry(): void }) {
  return <div className="file-preview-feedback" role="alert">
    <button type="button" className="office-retry" onClick={retry}>
      {t('client.chat.couldNotLoadSelectToRetry')}
    </button>
  </div>;
}

function useOfficeReader(file: Blob) {
  const port = useRef<MessagePort>();
  const { phase, ready, waitForReply, retry } = useFrameStartup();
  const [view, setView] = useState({ page: 1, count: 0, zoom: 1, busy: false });
  const viewRef = useRef(view);
  const [error, setError] = useState('');
  const failed = phase === 'failed' || !!error;
  // A swipe can reach the port before React has rendered the previous button press or page response.
  const update = (patch: Partial<typeof view>) => {
    viewRef.current = { ...viewRef.current, ...patch };
    setView(viewRef.current);
  };
  const change = (page: number, zoom: number) => {
    if (!port.current || viewRef.current.busy || page < 1 || page > viewRef.current.count) return;
    update({ zoom, busy: true });
    port.current.postMessage({ page, zoom });
  };
  const turn = (step: -1 | 1) => change(viewRef.current.page + step, viewRef.current.zoom);
  // Disconnect the old frame before a retry can attach a new port.
  useLayoutEffect(() => () => {
    port.current?.close(); port.current = undefined;
  }, [failed]);
  const connect = async (frame: HTMLIFrameElement) => {
    if (port.current) return;
    const channel = new MessageChannel();
    port.current = channel.port1;
    channel.port1.onmessage = ({ data }) => {
      if (!frame.isConnected || channel.port1 !== port.current) return;
      if (data.opening) { ready(); return; }
      if (data.failed) { setError('client.downloads.cannotPreviewTheFileCheckThatItIsReadableAnd'); return; }
      if (data.step === -1 || data.step === 1) return turn(data.step);
      update({ count: data.count, page: data.page, busy: false });
    };
    try {
      const bytes = await file.arrayBuffer();
      if (!frame.isConnected || port.current !== channel.port1) return;
      waitForReply();
      frame.contentWindow?.postMessage({ type: 'office-file', bytes }, '*', [bytes, channel.port2]);
    } catch {
      if (port.current === channel.port1) setError('client.filePreview.unavailable');
    }
  };
  return { ...view, error, failed, retry, connect, change, turn };
}

function OfficeReader({ file, html, name, slides, edit }: {
  file: Blob; html: string; name: string; slides: boolean; edit?: (page: number) => void;
}) {
  const { page, count, zoom, busy, error, failed, retry, connect, change, turn } = useOfficeReader(file);
  if (error) return <p className="file-preview-feedback" role="alert">{t(error)}</p>;
  if (failed) return <StartupError retry={retry} />;
  return <div className="office-preview">
    <div className="office-tools">
      {slides && <>
        <button aria-label={t('client.mobile.previousPage')} disabled={busy || page <= 1}
          onClick={() => turn(-1)}><ChevronLeft /></button>
        <span role="status">{count ? `${page} / ${count}` : '…'}</span>
        <button aria-label={t('client.mobile.nextPage')} disabled={busy || page >= count}
          onClick={() => turn(1)}><ChevronRight /></button>
      </>}
      <button aria-label={t('client.filePreview.pdfZoomOut')} disabled={!count || busy || zoom <= 0.5}
        onClick={() => change(page, zoom - 0.25)}><ZoomOut /></button>
      <button title={t('client.workspaceActions.fitToWindow')} aria-label={t('client.workspaceActions.fitToWindow')}
        disabled={!count || busy} onClick={() => change(page, 1)}>{Math.round(zoom * 100)}%</button>
      <button aria-label={t('client.filePreview.pdfZoomIn')} disabled={!count || busy || zoom >= 3}
        onClick={() => change(page, zoom + 0.25)}><ZoomIn /></button>
      {slides && <button type="button" className="office-edit" disabled={!edit || !count || busy}
        onClick={() => edit?.(page)}><Pencil aria-hidden="true" />{t('client.presentations.edit')}</button>}
    </div>
    {!count && <p className="file-preview-feedback" role="status">{t('client.projectBrowser.loading')}</p>}
    <iframe title={name} srcDoc={html} sandbox="allow-scripts" referrerPolicy="no-referrer"
      onLoad={event => { void connect(event.currentTarget); }} />
  </div>;
}

interface OfficePreviewProps extends ProjectPreviewProps {
  load: PreviewLoader; format: OfficeFormat; loadFrame: OfficeFrameLoader; fontScale?: number;
  saveCopy: (name: string, bytes: Uint8Array) => Promise<boolean>;
}

function ReaderFrame({ file, format, loadFrame, name, edit }: Pick<OfficePreviewProps, 'format' | 'loadFrame'> & {
  file: Blob; name: string; edit?: (page: number) => void;
}) {
  const [html, setHtml] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setHtml(''); setFailed(false);
    void loadFrame(format).then(value => { if (current) setHtml(value); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [loadFrame, format, attempt]);
  if (failed) return <StartupError retry={() => setAttempt(value => value + 1)} />;
  if (!html) return <p className="file-preview-feedback" role="status">
    {t('client.projectBrowser.loading')}</p>;
  return <OfficeReader file={file} html={html} name={name} slides={format === 'pptx'} edit={edit} />;
}

export default function OfficePreview(props: OfficePreviewProps) {
  const { load, format, loadFrame, document, active, connected, presentation } = props;
  const name = document.path.split(/[\\/]/).at(-1)!;
  const legacy = /\.ppt$/i.test(name);
  const editor = useRef<PresentationEditorHandle>(null);
  const view = useMemo<PresentationView>(() => ({
    getSnapshot: () => editor.current!.getSnapshot(),
    save: () => editor.current?.save() ?? Promise.resolve(false),
  }), []);
  // Keep the frame and its original input stable across saves, theme updates and tab changes.
  const [editing, setEditing] = useState<{ file: Blob; slide: number }>();
  const data = presentation?.current.data;
  const file = useMemo(() => !editing && active && data
    ? new Blob([toByteArray(data)], { type: presentationMime }) : undefined, [editing, active, data]);
  const result = usePreviewFile({ load, document, connected, enabled: active && !editing && !data });
  const source = file ?? result.file;
  const edit = (slide: number) => {
    if (source && (!presentation || presentation.attach(view))) setEditing({ file: source, slide });
  };
  useLayoutEffect(() => () => presentation?.detach(view), [presentation, view]);
  useEffect(() => {
    if (!active || !connected) void presentation?.flush();
  }, [active, connected, presentation]);
  useEffect(() => {
    if (active && source && !editing && !presentation?.editing && (legacy || presentation?.current.dirty)) edit(1);
  }, [active, source, editing, legacy, presentation, presentation?.editing]);
  if (editing) {
    const copyOnly = presentation?.current.copyOnly ?? true;
    const copy = (bytes: Uint8Array) => props.saveCopy(name, bytes);
    const save = (bytes: Uint8Array) => {
      if (!presentation) return copy(bytes);
      if (!copyOnly && !connected) return Promise.resolve(false);
      return presentation.saveFrom(view, bytes, copyOnly ? () => copy(bytes) : undefined);
    };
    return <PresentationEditor ref={editor} name={name} file={editing.file} loadFrame={loadFrame}
      active={active} initialSlide={editing.slide} fontScale={props.fontScale}
      onDirty={dirty => presentation?.changed(view, dirty)} onSave={save} saveCopy={copyOnly}
      disabledSave={!connected && !copyOnly} onSaveCopy={copyOnly ? undefined : copy} />;
  }
  if (!active) return null;
  if (result.error && !file) return <p className="file-preview-feedback" role="alert">{t(result.error)}</p>;
  if (!source || legacy) return <p className="file-preview-feedback" role="status">
    {t(legacy && presentation?.editing ? 'client.projectBrowser.readOnly' : 'client.projectBrowser.loading')}</p>;
  return <ReaderFrame key={[document.revision, presentation?.current.checkpoint].join(':')}
    file={source} name={name} format={format}
    loadFrame={loadFrame} edit={presentation?.editing ? undefined : edit} />;
}
