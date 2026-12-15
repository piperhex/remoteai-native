import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react';
import { displayText as t } from '../../localization/messages';
import type { ProjectPreviewProps } from '../../project-browser/preview';
import { usePreviewFile } from '../usePreviewFile';
import { useFrameStartup } from '../useFrameStartup';
import type { PreviewLoader } from '../kinds';
import type { OfficeFormat } from './format';
import '../browserFilePreview.css';
import './office.css';

export type OfficeFrameLoader = (format: OfficeFormat) => Promise<string>;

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
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const failed = phase === 'failed' || !!error;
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
      setCount(data.count); setPage(data.page); setBusy(false);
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
  const change = (nextPage: number, nextZoom: number) => {
    setBusy(true); setZoom(nextZoom);
    port.current?.postMessage({ page: nextPage, zoom: nextZoom });
  };
  return { page, count, zoom, busy, error, failed, retry, connect, change };
}

function OfficeReader({ file, html, name, slides }: { file: Blob; html: string; name: string; slides: boolean }) {
  const { page, count, zoom, busy, error, failed, retry, connect, change } = useOfficeReader(file);
  if (error) return <p className="file-preview-feedback" role="alert">{t(error)}</p>;
  if (failed) return <StartupError retry={retry} />;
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
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setHtml(''); setFailed(false);
    if (active) void loadFrame(format).then(value => { if (current) setHtml(value); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [loadFrame, format, active, attempt]);
  if (result.error) return <p className="file-preview-feedback" role="alert">{t(result.error)}</p>;
  if (failed) return <StartupError retry={() => setAttempt(value => value + 1)} />;
  if (!result.file || !html) return <p className="file-preview-feedback" role="status">
    {t('client.projectBrowser.loading')}</p>;
  return <OfficeReader key={document.revision} file={result.file} html={html} name={document.path.split(/[\\/]/).at(-1)!}
    slides={format === 'pptx'} />;
}
