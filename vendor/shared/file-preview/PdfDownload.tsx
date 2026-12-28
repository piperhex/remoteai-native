import { createContext, useContext, useRef, useState } from 'react';
import { Check, Download, LoaderCircle } from 'lucide-react';
import { displayText as t } from '../localization/messages';

export type PdfDownload = (file: Blob, name: string, button: HTMLButtonElement, url?: string) => Promise<void>;
export const PdfDownloadContext = createContext<PdfDownload | 'saved' | undefined>(undefined);

/** The file is already loaded by the viewer. Only a deliberate click may publish a download. */
export function PdfDownloadButton({ file, name }: { file: Blob; name: string }) {
  const download = useContext(PdfDownloadContext);
  const pending = useRef(false);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  if (!download) return null;
  const saved = download === 'saved' || state === 'saved';
  const saving = state === 'saving';
  const label = saved ? t('client.downloads.addedToDownloads') : t('client.downloads.download', { name });
  const Icon = saved ? Check : saving ? LoaderCircle : Download;
  const run = async (button: HTMLButtonElement) => {
    if (saved || pending.current || typeof download !== 'function') return;
    pending.current = true;
    setState('saving');
    try {
      await download(file, name, button);
      setState('saved');
    } catch {
      setState('failed');
    } finally { pending.current = false; }
  };
  return <>
    <button className="file-pdf-download" type="button" disabled={saved || saving} aria-busy={saving}
      title={label} aria-label={label} onClick={event => { void run(event.currentTarget); }}>
      <Icon size={17} aria-hidden />
    </button>
    {state === 'failed' && <span className="file-pdf-error" role="alert">{t('client.downloads.downloadFailed')}</span>}
  </>;
}
