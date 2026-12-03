import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react';
import { displayText as t } from '../../localization/messages';
import type { ProjectPreviewProps } from '../../project-browser/preview';
import { usePreviewFile } from '../usePreviewFile';
import type { PreviewLoader } from '../kinds';
import type { OfficeFormat } from './format';
import './office.css';

export type OfficeFrameLoader = (format: OfficeFormat) => Promise<string>;
const FRAME_START_TIMEOUT = 20_000;

function OfficeReader({ file, html, name, slides }: { file: Blob; html: string; name: string; slides: boolean }) {
  const port = useRef<MessagePort>();
  const startup = useRef<number>();
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => {
    window.clearTimeout(startup.current);
    port.current?.close(); port.current = undefined;
  }, []);
  const connect = async (frame: HTMLIFrameElement) => {
    if (port.current) return;
    const channel = new MessageChannel();
    port.current = channel.port1;
    channel.port1.onmessage = ({ data }) => {
      window.clearTimeout(startup.current);
      if (data.opening) return;
      if (data.failed) { setFailed(true); return; }
      setCount(data.count); setPage(data.page); setBusy(false);
    };
    try {
      const bytes = await file.arrayBuffer();
      if (!frame.isConnected) return;
      startup.current = window.setTimeout(() => setFailed(true), FRAME_START_TIMEOUT);
      frame.contentWindow?.postMessage({ type: 'office-file', bytes }, '*', [bytes, channel.port2]);
    } catch { setFailed(true); }
  };
  const change = (nextPage: number, nextZoom: number) => {
    setBusy(true); setZoom(nextZoom);
    port.current?.postMessage({ page: nextPage, zoom: nextZoom });
  };
  if (failed) return <p className="file-preview-feedback" role="alert">{t('client.filePreview.unavailable')}</p>;
  return <div className="office-preview">
    <div className="office-tools">
      {slides && <>
        <button aria-label={t('client.mobile.previousPage')} disabled={busy || page <= 1}
          onClick={() => change(page - 1, zoom)}><ChevronLeft /></button>
        <span role="status">{count ? `${page} / ${count}` : '…'}</span>
        <button aria-label={t('client.mobile.nextPage')} disabled={busy || page >= count}
          onClick={() => change(page + 1, zoom)}><ChevronRight /></button>
      </>}
      <button aria-label={t('client.filePreview.pdfZoomOut')} disabled={!count || busy || zoom <= 0.5}
        onClick={() => change(page, zoom - 0.25)}><ZoomOut /></button>
      <button title={t('client.workspaceActions.fitToWindow')} aria-label={t('client.workspaceActions.fitToWindow')}
        disabled={!count || busy} onClick={() => change(page, 1)}>{Math.round(zoom * 100)}%</button>
      <button aria-label={t('client.filePreview.pdfZoomIn')} disabled={!count || busy || zoom >= 3}
        onClick={() => change(page, zoom + 0.25)}><ZoomIn /></button>
    </div>
    {!count && <p className="file-preview-feedback" role="status">{t('client.projectBrowser.loading')}</p>}
    <iframe title={name} srcDoc={html} sandbox="allow-scripts" referrerPolicy="no-referrer"
      onLoad={event => { void connect(event.currentTarget); }} />
  </div>;
}

export default function OfficePreview(props: ProjectPreviewProps & {
  load: PreviewLoader; format: OfficeFormat; loadFrame: OfficeFrameLoader;
}) {
  const { load, format, loadFrame, document, active, connected } = props;
  const result = usePreviewFile({ load, document, connected, enabled: active });
  const [html, setHtml] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setHtml(''); setFailed(false);
    if (active) void loadFrame(format).then(value => { if (current) setHtml(value); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [loadFrame, format, active]);
  if (result.error || failed) return <p className="file-preview-feedback" role="alert">
    {t(result.error || 'client.filePreview.unavailable')}</p>;
  if (!result.file || !html) return <p className="file-preview-feedback" role="status">
    {t('client.projectBrowser.loading')}</p>;
  return <OfficeReader key={document.revision} file={result.file} html={html} name={document.path.split(/[\\/]/).at(-1)!}
    slides={format === 'pptx'} />;
}
