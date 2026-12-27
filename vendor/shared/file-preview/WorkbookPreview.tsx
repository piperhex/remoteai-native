import { useEffect, useState } from 'react';
import { useDesktopLayout } from '../layout/useDesktopLayout';
import { displayText as t } from '../localization/messages';
import { isDesktopApp } from '../platform/localBackend';
import { BrowserEditor } from '../workbooks/BrowserEditor';
import { maxWorkbookBytes, maxWorkbookMiB, workbookMime } from '../workbooks/format';
import type { WorkbookPreview as Preview } from '../workbooks/recent';
import { useWorkbookPreview } from '../workbooks/useWorkbookPreview';
import { checkByteLimit, type PreviewLoader } from './kinds';
import { readPreviewBlob } from './readPreviewBlob';
import styles from './workspace/preview.module.less';
import './workbookPreview.css';

type Props = Omit<Preview, 'bytes'> & ({ load: PreviewLoader } | { url: string; size?: number });

function Feedback({ large, retry }: { large: boolean; retry?(): void }) {
  return <div role="status" className={styles.feedback}>
    {large ? t('client.workbooks.tooLarge', { size: maxWorkbookMiB }) : t('client.workbooks.previewFailed')}
    {!large && retry && <button type="button" onClick={retry}>{t('client.workbooks.retry')}</button>}
  </div>;
}

export function WorkbookPreview({ retry, ...file }: Preview & { retry?(): void }) {
  const { view, key, failed } = useWorkbookPreview(file);
  const desktop = useDesktopLayout();
  if (failed) return <Feedback large={file.bytes.length > maxWorkbookBytes} retry={retry} />;
  return <div className="workbook-preview">
    <BrowserEditor key={key} view={view} mobile={!desktop && !isDesktopApp} />
  </div>;
}

export function WorkbookFilePreview(props: Props) {
  const { name, path, source } = props;
  const load = 'load' in props ? props.load : undefined;
  const url = 'url' in props ? props.url : '';
  const size = 'size' in props ? props.size : undefined;
  const [bytes, setBytes] = useState<Uint8Array>();
  const [error, setError] = useState<'large' | 'failed'>();
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState(0);
  const retry = () => setAttempt(value => value + 1);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setBytes(undefined); setError(undefined); setProgress(0);
    const check = (length: number) => checkByteLimit(length, maxWorkbookBytes);
    const read = async () => {
      const blob = load ? await load(path, { signal, progress(received, total) {
        if (total && !signal.aborted) setProgress(Math.round(received / total * 100));
      } }) : await readPreviewBlob({ url, signal, size, check, type: workbookMime });
      check(blob.size);
      if (signal.aborted) return;
      const result = await blob.arrayBuffer();
      if (!signal.aborted) setBytes(new Uint8Array(result));
    };
    void read().catch(cause => {
      if (!signal.aborted) setError(cause?.message === 'client.filePreview.tooLarge' ? 'large' : 'failed');
    });
    return () => controller.abort();
  }, [load, path, url, size, attempt]);
  if (error) return <Feedback large={error === 'large'} retry={retry} />;
  if (!bytes) return <p role="status" className={styles.feedback}>
    {t('client.chat.loadingFile')} {progress > 0 && progress + '%'}</p>;
  return <WorkbookPreview {...{ name, path, source, bytes, retry }} />;
}
