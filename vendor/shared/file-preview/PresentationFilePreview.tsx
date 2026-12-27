import { useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Modal } from 'antd';
import { displayText as t } from '../localization/messages';
import { savePresentationCopy } from '../presentation/browserFiles';
import { presentationMiB } from '../presentation/files';
import { browserOfficeFrame } from './office/browserScript';
import { legacyPresentationMime, maxPresentationBytes, presentationMime } from './office/format';
import { PresentationEditor } from './office/PresentationEditor';
import { checkByteLimit, type PreviewLoader } from './kinds';
import { readPreviewBlob } from './readPreviewBlob';
import { CurrentResource } from './workspace/browserResources';
import styles from './workspace/preview.module.less';
import '../presentation/presentation.css';

interface Props {
  path: string; name: string; active: boolean; load?: PreviewLoader; url: string; size?: number;
  fileActions?: ReactNode;
}

const check = (size: number) => checkByteLimit(size, maxPresentationBytes);

function usePresentationFile({ path, name, load, url, size }: Props) {
  const [file, setFile] = useState<Blob>();
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const type = /\.ppt$/i.test(name) ? legacyPresentationMime : presentationMime;
    setFile(undefined); setError(''); setProgress(0);
    const read = async () => {
      const blob = load ? await load(path, { signal, progress(received, total) {
        if (!signal.aborted && total) setProgress(Math.round(received / total * 100));
      } }) : await readPreviewBlob({ url, signal, size, type, check });
      check(blob.size);
      if (!signal.aborted) setFile(blob);
    };
    void read().catch(cause => {
      if (!signal.aborted) setError(cause?.message === 'client.filePreview.tooLarge'
        ? 'client.presentations.tooLarge' : 'client.filePreview.unavailable');
    });
    return () => controller.abort();
  }, [path, name, load, url, size, attempt]);
  return { file, error, progress, retry: () => setAttempt(value => value + 1) };
}

function useDraftProtection(dirty: boolean) {
  const resource = useContext(CurrentResource);
  const [discard, setDiscard] = useState<() => void>();
  useLayoutEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    if (resource) resource.beforeDiscard = proceed => setDiscard(() => proceed);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (resource) delete resource.beforeDiscard;
    };
  }, [resource, dirty]);
  return <Modal open={!!discard} width={400} title={t('client.presentations.discard')}
    cancelText={t('client.projectExplorer.cancel')} okText={t('client.presentations.discardAction')}
    okButtonProps={{ danger: true }} onCancel={() => setDiscard(undefined)}
    onOk={() => { setDiscard(undefined); discard?.(); }}>
    {t('client.presentations.discardHint')}
  </Modal>;
}

/** Chat attachments can be edited as copies. Only the project browser has write access to originals. */
export default function PresentationFilePreview(props: Props) {
  const { file, progress, error, retry } = usePresentationFile(props);
  const [dirty, setDirty] = useState(false);
  const prompt = useDraftProtection(dirty);
  if (error) return <div className={styles.feedback} role="alert">
    {t(error, { size: presentationMiB })}
    {props.fileActions}
    {error !== 'client.presentations.tooLarge' &&
      <button type="button" onClick={retry}>{t('client.terminal.retry')}</button>}
  </div>;
  if (!file) return <p className={styles.feedback} role="status">
    {t('client.chat.loadingFile')} {progress > 0 && progress + '%'}</p>;
  return <div className="presentation-page">
    <PresentationEditor name={props.name} file={file} loadFrame={browserOfficeFrame} active={props.active}
      onDirty={setDirty} saveCopy onSave={bytes => savePresentationCopy(props.name, bytes)}
      fileActions={props.fileActions} />
    {prompt}
  </div>;
}
