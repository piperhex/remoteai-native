import { Button, Popconfirm, Spin } from 'antd';
import { GitIcon } from '../views/GitIcon';
import { useEffect, useRef, useState } from 'react';
import { displayError, t } from '../../localization/browserClient';
import type { StagingResponse } from '../../remote-chat/gitExtras/staging';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { stagingRequest, type targetFile } from './model';

type Document = Extract<StagingResponse, { kind: 'source' }>;
export type Jump = ReturnType<typeof targetFile> & { path: string; line: number };

export function SourceEditor({ jump, panel, connected, onReturn }: {
  jump: Jump; panel: RemoteGit; connected: boolean; onReturn: () => void;
}) {
  const { path, root, line, snapshot } = jump;
  const [file, setFile] = useState<Document>();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const editor = useRef<HTMLTextAreaElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [confirming, confirm] = useState(false);
  const client = panel.client.staging;
  useEffect(() => {
    if (!client || !connected || file) return;
    let valid = true;
    client(root, { action: 'source', ...snapshot }).then(result => {
      if (result.kind !== 'source') throw new Error('client.gitStaging.sourceUnavailable');
      if (valid) { setFile(result); setDraft(result.text.replace(/\r\n/g, '\n')); setError(''); }
    }).catch(reason => { if (valid) setError(displayError(reason)); });
    return () => { valid = false; };
  }, [client, connected, root, snapshot, file]);
  useEffect(() => {
    if (!editor.current || !file) return;
    const node = editor.current;
    const lines = node.value.split('\n');
    const index = Math.max(0, Math.min(line - 1, lines.length - 1));
    const start = lines.slice(0, index).reduce((sum, item) => sum + item.length + 1, 0);
    node.focus();
    node.setSelectionRange(start, start + lines[index].length);
    node.scrollTop = Math.max(0, index - 2) * parseFloat(getComputedStyle(node).lineHeight);
  }, [file, line]);
  const dirty = !!file && file.text.replace(/\r\n/g, '\n') !== draft;
  const save = () => {
    if (!file || file.readOnly || !connected || panel.busy || !dirty) return;
    void panel.runGitTask(async () => {
      const text = file.text.includes('\r\n') && !/(^|[^\r])\n/.test(file.text) ? draft.replace(/\n/g, '\r\n') : draft;
      const result = await stagingRequest(panel, root, { action: 'save', ...snapshot, revision: file.revision, text });
      if (result.kind !== 'done') throw new Error('client.gitStaging.unavailable');
      onReturn();
    }, 'client.gitStaging.saved');
  };
  return <div className="git-tools-stack" onKeyDown={event => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    if (confirming) confirm(false);
    else back.current?.click();
  }}>
    <div className="git-tools-row">
      <Popconfirm open={confirming} onOpenChange={confirm} title={t('client.gitStaging.leaveEditor')}
        disabled={!dirty} overlayStyle={{ maxWidth: 400 }}
        okText={t('client.git.rollBack')} cancelText={t('client.accounts.cancel')} onConfirm={onReturn}>
        <Button data-git-back ref={back} icon={<GitIcon name="back" size={15} />} disabled={panel.busy}
          onClick={dirty ? undefined : onReturn}>
          {t('client.gitStaging.return')}</Button>
      </Popconfirm>
      <strong>{path}</strong>
      <Button type="primary" disabled={!dirty || !connected || panel.busy || file?.readOnly}
        icon={<GitIcon name="save" size={15} />} onClick={save}>{t('client.gitStaging.save')}</Button>
    </div>
    {!file && !error && connected && <Spin />}
    {error && <p role="alert" className="git-tools-message git-tools-danger">{error}</p>}
    {file && <textarea ref={editor} className="git-stage-source git-tools-scroll" wrap="off" spellCheck={false}
      readOnly={file.readOnly || panel.busy} aria-label={path} value={draft}
      onChange={event => setDraft(event.target.value)} onKeyDown={event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.stopPropagation(); event.preventDefault(); save();
        }
      }} />}
  </div>;
}
