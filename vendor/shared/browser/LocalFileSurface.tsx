import { useEffect, useRef, useState } from 'react';
import { Button, theme } from 'antd';
import { FileText } from 'lucide-react';
import { canPreviewCompletedDownload } from '../downloads/previewCompletedDownload';
import { filePreviewKind } from '../file-preview/kinds';
import { isPresentation } from '../file-preview/office/format';
import { CurrentResource } from '../file-preview/workspace/browserResources';
import { FilePreviewPanel } from '../file-preview/workspace/FilePreviewPanel';
import type { BrowserFileAddress } from '../file-preview/resourceAddress';
import { filePreviewApi, type FilePreviewData } from '../file-preview/workspace/api';
import { PreviewContent } from '../file-preview/workspace/PreviewContent';
import { uiText } from '../localization/uiText';
import type { MarketText } from '../provider-market/i18n';
import { isDesktopApp } from '../platform/localBackend';
import { useCompactBrowser } from './bookmarks/useCompactBrowser';

interface FilePreview { data: FilePreviewData; release: () => void }

async function loadPreview(address: BrowserFileAddress): Promise<FilePreview> {
  if (isDesktopApp) {
    const data = await filePreviewApi.open({ path: address.path, threadId: null });
    if (!data) throw new Error('File preview unavailable');
    const url = new URL(data.url);
    url.search = address.url.search;
    url.hash = address.url.hash;
    return { data: { ...data, url: url.href }, release: () => {
      void filePreviewApi.close(data.sessionId).catch(error => console.error('Failed to release file preview', error));
    } };
  }
  const file = address.file;
  if (!file) throw new Error('File selection required');
  const kind = isPresentation(file.name) ? 'presentation' : filePreviewKind(file.name) ?? 'text';
  if ((kind === 'text' || kind === 'markdown')
    && !canPreviewCompletedDownload({ name: file.name, size: file.size, mimeType: file.type })) {
    throw new Error('File preview unavailable');
  }
  const text = kind === 'text' || kind === 'markdown' ? await file.text() : null;
  const blob = kind === 'html' ? file.slice(0, file.size, 'text/html') : file;
  const url = URL.createObjectURL(blob);
  return { data: { sessionId: '', path: address.path, name: file.name, kind, text,
    size: file.size, url: url + address.url.hash }, release: () => URL.revokeObjectURL(url) };
}

function ChooseFile({ name, select, t }: { name: string; select: (file: File) => void; t: MarketText }) {
  const { token } = theme.useToken();
  const mobile = useCompactBrowser();
  const input = useRef<HTMLInputElement>(null);
  const [mismatch, setMismatch] = useState(false);
  return <section className="pm-browser-surface pm-browser-feedback" style={mobile ? {
    background: 'var(--app-surface, #fff)', color: 'var(--app-muted, #667085)', textAlign: 'center',
  } : undefined}>
    <FileText size={32} aria-hidden /><strong style={{ maxWidth: '100%', overflowWrap: 'anywhere' }}>{name}</strong>
    <Button type="primary" onClick={() => input.current?.click()}
      style={{ background: mobile ? 'var(--app-accent, #08795d)' : token.colorPrimary,
        color: mobile ? 'var(--app-canvas, #fff)' : token.colorTextLightSolid, paddingInline: token.paddingSM }}>
      {uiText('client.cliImport.chooseFile')}</Button>
    <input hidden type="file" ref={input} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file?.name === name) select(file);
      else if (file) setMismatch(true);
    }} />
    {mismatch && <p role="alert" style={{ overflowWrap: 'anywhere' }}>{t('market.selectItem', { name })}</p>}
  </section>;
}

/** Disk reads stay on the viewing desktop. A web client must choose its own local file. */
export function LocalFileSurface({ address, active = true, select, t }: {
  address: BrowserFileAddress; active?: boolean; select: (file: File) => void; t: MarketText;
}) {
  const [data, setData] = useState<FilePreviewData>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!isDesktopApp && !address.file) return;
    let current = true;
    let release: (() => void) | undefined;
    void loadPreview(address).then(preview => {
      if (!current) { preview.release(); return; }
      release = preview.release;
      setData(preview.data);
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; release?.(); };
  }, [address]);
  if (!isDesktopApp && !address.file) return <ChooseFile name={address.name} select={select} t={t} />;
  if (data) return <div className="website-file-content">
    {data.kind === 'presentation' ? <CurrentResource.Provider value={address}>
      <FilePreviewPanel data={data} active={active} embedded fileActions={false} />
    </CurrentResource.Provider> : <PreviewContent data={data} source={false} />}
  </div>;
  return <div className="pm-browser-surface pm-browser-feedback" role="status"><p>{uiText(failed
    ? 'client.downloads.cannotReadTheFileCheckThatItExistsAndIs' : 'client.projectBrowser.loading')}</p></div>;
}
