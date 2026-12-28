import { useEffect, useState, type ReactNode } from 'react';
import { Button, Checkbox, Popconfirm, Spin, Typography } from 'antd';
import { GitIcon } from '../views/GitIcon';
import { displayError } from '../../localization/browserClient';
import { label } from './model';
import { useGitHost } from './host';

export function Feedback({ error, loading, retry }: { error?: unknown; loading?: boolean; retry?: () => void }) {
  if (error) return <div role="alert" className="git-tools-message git-tools-danger">
    {displayError(error)} {retry && <Button size="small" onClick={retry}>{label('refresh')}</Button>}</div>;
  return loading ? <Spin size="small" className="git-extra-busy" /> : null;
}

export function Refresh({ refresh, loading }: { refresh: () => void; loading?: boolean }) {
  return <Button aria-label={label('refresh')} icon={<GitIcon name="refresh" />} onClick={refresh}
    disabled={loading} type="text" />;
}

export function Confirm({ prompt, disabled, onConfirm, children, danger, primary }: {
  prompt: ReactNode; disabled?: boolean; onConfirm: () => Promise<unknown> | void;
  children: ReactNode; danger?: boolean; primary?: boolean;
}) {
  return <Popconfirm title={prompt} disabled={disabled} onConfirm={onConfirm}
    styles={{ root: { maxWidth: 'min(400px, calc(100vw - 24px))' } }}
    okText={label('confirm')} cancelText={label('cancel')} okButtonProps={{ danger }}>
    <Button disabled={disabled} danger={danger} type={primary ? 'primary' : 'default'}>{children}</Button>
  </Popconfirm>;
}

export function togglePath(paths: string[], path: string) {
  return paths.includes(path) ? paths.filter(item => item !== path) : [...paths, path];
}

export function FilePicker({ files, selected, onChange, onView, active, disabled }: {
  files: { path: string; status: string; safe?: boolean }[]; selected: string[];
  onChange: (paths: string[]) => void; onView: (path: string) => void; active: string; disabled?: boolean;
}) {
  return <div className="git-tools-scroll git-extra-list">{files.map(file =>
    <div key={file.path} className="git-extra-item" data-active={active === file.path}>
      <Checkbox aria-label={file.path} checked={selected.includes(file.path)}
        disabled={disabled || file.safe === false} onChange={() => onChange(togglePath(selected, file.path))} />
      <button type="button" className="git-extra-name" onClick={() => onView(file.path)}>
        <code>{file.status}</code> {file.path}</button>
      {file.safe === false && <Typography.Text type="secondary">{label('preserve')}</Typography.Text>}
    </div>)}</div>;
}

export function PatchActions({ text, downloadOnly }: { text: string; downloadOnly?: boolean }) {
  const host = useGitHost();
  const [feedback, setFeedback] = useState('');
  useEffect(() => setFeedback(''), [text]);
  const copy = async () => {
    try { await host.copy(text); setFeedback(label('copyDone')); }
    catch { setFeedback(label('copyFailed')); }
  };
  const save = async () => {
    try { await host.savePatch(text); setFeedback(label('completed')); }
    catch (reason) { setFeedback(displayError(reason)); }
  };
  return <div className="git-tools-row">
    {!downloadOnly && <Button icon={<GitIcon name="copy" />} onClick={() => void copy()}>{label('copy')}</Button>}
    <Button icon={<GitIcon name="fetch" />} onClick={() => void save()}>{label('download')}</Button>
    {feedback && <span className="git-tools-message" role="status">{feedback}</span>}
  </div>;
}

export function PatchView({ text, exportable = false }: { text: string; exportable?: boolean }) {
  return <div className="git-tools-stack">
    {exportable && <PatchActions text={text} />}
    <pre className="git-tools-scroll git-tools-code git-extra-diff">{text}</pre>
  </div>;
}
