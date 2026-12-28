import { Modal, Popover } from 'antd';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../localization/browserClient';
import { GitFileIcon } from '../views/GitFileIcon';
import { GitIcon, type GitIconName } from '../views/GitIcon';
import { GitVirtualList } from '../views/GitVirtualList';
import { useGitTheme } from '../views/gitTheme';
import './dialog.less';

export interface FileChoice { path: string }

interface Navigation {
  path: string;
  files: readonly FileChoice[];
  choose?: (path: string) => void;
}

interface Props extends Navigation {
  title: string;
  revision?: string;
  header?: ReactNode;
  close: () => void;
  locked?: boolean;
  children: ReactNode;
}

export function Tool({ icon, label, run, active, disabled, className, shortcut }: {
  icon: GitIconName; label: string; run: () => void; active?: boolean; disabled?: boolean;
  className?: string; shortcut?: string;
}) {
  return <button type="button" className={'git-diff-tool ' + (className ?? '')} onClick={run}
    aria-pressed={active} title={shortcut ? label + ' (' + shortcut + ')' : label} aria-keyshortcuts={shortcut}
    aria-label={label} disabled={disabled}><GitIcon name={icon} /></button>;
}

const byPath = (file: FileChoice) => file.path;

function FilePicker({ path, files, choose }: Navigation) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const theme = useGitTheme();
  const label = t('client.gitStaging.showFiles');
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [open]);
  return <Popover trigger="click" placement="bottom" arrow={false} open={open} onOpenChange={setOpen}
    styles={{ root: { maxWidth: 'min(400px, calc(100vw - 16px))' }, body: { padding: 8 } }}
    content={<div className="git-diff-options" style={theme}>
      <GitVirtualList label={label} className="git-diff-file-list git-tools-scroll" items={files} itemKey={byPath}>
        {file => <button type="button" aria-current={file.path === path} title={file.path}
          onClick={() => { setOpen(false); trigger.current?.focus(); choose?.(file.path); }}>
          <GitFileIcon path={file.path} /><span>{file.path}</span>
        </button>}
      </GitVirtualList>
    </div>}>
    <button type="button" ref={trigger} className="git-diff-tool" title={label} aria-label={label} aria-expanded={open}
      disabled={!choose || !files.length}><GitIcon name="fileList" /></button>
  </Popover>;
}

function FileControls(props: Navigation) {
  const { files, path, choose } = props;
  const index = files.findIndex(file => file.path === path);
  const disabled = !choose || files.length < 2;
  const move = (by: number) => choose?.(files[(index + by + files.length) % files.length].path);
  useEffect(() => {
    if (disabled) return;
    const navigate = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.isComposing || event.defaultPrevented) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      event.stopPropagation();
      move(event.key === 'ArrowRight' ? 1 : -1);
    };
    window.addEventListener('keydown', navigate, true);
    return () => window.removeEventListener('keydown', navigate, true);
  });
  return <div className="git-diff-file-controls">
    <Tool icon="back" label={t('client.gitStaging.previousFile')} shortcut="Alt+ArrowLeft" disabled={disabled}
      run={() => move(-1)} />
    <FilePicker {...props} />
    {index >= 0 && <span>{index + 1} / {files.length}</span>}
    <Tool icon="forward" label={t('client.gitStaging.nextFile')} shortcut="Alt+ArrowRight" disabled={disabled}
      run={() => move(1)} />
  </div>;
}

// Move keyboard events into the dialog before the motion callback. Esc must also work on the first frame.
function focusDialog(node: HTMLDivElement | null) {
  if (!node) return;
  queueMicrotask(() => {
    const dialog = node.closest<HTMLElement>('.git-diff-wrap');
    if (dialog?.isConnected && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
  });
}

export function DiffDialog(props: Props) {
  const { title, path, revision, files, choose, close, locked, children, header } = props;
  const [trigger] = useState(() => document.activeElement);
  const bar = useRef<HTMLDivElement>(null);
  // The source editor and its confirmation popover unmount together when returning to the patch.
  useLayoutEffect(() => { focusDialog(bar.current); }, [locked]);
  useEffect(() => () => {
    if (!(trigger instanceof HTMLElement)) return;
    requestAnimationFrame(() => {
      if (trigger.isConnected && document.activeElement === document.body) trigger.focus({ preventScroll: true });
    });
  }, [trigger]);
  const [full, setFull] = useState(false);
  const theme = useGitTheme();
  const directory = path.lastIndexOf('/') + 1;
  const maximize = () => setFull(value => !value);
  return <Modal open centered width={full ? '100vw' : 'min(94vw, 1600px)'} title={title} footer={null}
    style={theme} className={'git-diff-modal' + (full ? ' git-diff-full' : '')}
    classNames={{ wrapper: 'git-diff-wrap' }} closable={!locked} closeIcon={<GitIcon name="close" />}
    onCancel={() => { if (!locked) close(); }} maskClosable={!locked}>
    <div className="git-diff-title" ref={bar}>
      <div className="git-diff-name" title={path} onDoubleClick={maximize}>
        <GitFileIcon path={path} />
        <strong>{path.slice(directory)}</strong>
        {directory > 0 && <span>{path.slice(0, directory - 1)}</span>}
        {revision && <code>{revision}</code>}
      </div>
      {header}
      {choose && <FileControls files={files} path={path} choose={locked ? undefined : choose} />}
      <Tool icon={full ? 'restoreSize' : 'maximize'} run={maximize} className="git-diff-size"
        label={t(full ? 'client.projectBrowser.exitFullscreen' : 'client.projectBrowser.enterFullscreen')} />
    </div>
    {children}
  </Modal>;
}
