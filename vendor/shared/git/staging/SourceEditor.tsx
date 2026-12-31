import { Button, Popconfirm } from 'antd';
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { displayError, t } from '../../localization/browserClient';
import { CurrentVersion } from '../diff/CurrentVersion';
import type { useViewOptions } from '../diff/DiffToolbar';
import { GitIcon } from '../views/GitIcon';
import type { SaveState } from './sourceDraft';
import type { Jump } from './useSourceEdit';

interface Props extends ReturnType<typeof useViewOptions> {
  jump: Jump;
  connected: boolean;
  onReturn: (discard?: boolean) => void;
}

function SourceText({ draft, path, line, column }: Jump) {
  const editor = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const node = editor.current!;
    const lines = node.value.split('\n');
    const index = Math.max(0, Math.min(line - 1, lines.length - 1));
    const start = lines.slice(0, index).reduce((sum, item) => sum + item.length + 1, 0);
    node.focus();
    const caret = start + Math.min(column ?? 0, lines[index].length);
    node.setSelectionRange(caret, column === undefined ? start + lines[index].length : caret);
    // A no-wrap textarea can round the line box differently than its computed line-height.
    // Measure the actual pitch so even a subpixel difference cannot accumulate across a long file.
    const style = getComputedStyle(node);
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const pitch = (node.scrollHeight - padding) / lines.length;
    node.scrollTop = Math.max(0, index - 2) * pitch;
  }, [draft, line, column]);
  return <textarea ref={editor} className="git-stage-source git-tools-scroll" wrap="off" spellCheck={false}
    aria-label={path} defaultValue={draft.file.text} readOnly={draft.file.readOnly}
    onCompositionStart={() => draft.composition(true)} onCompositionEnd={() => draft.composition(false)}
    onChange={event => draft.update(event.target.value.replace(/\n/g, draft.newline))}
    onKeyDown={event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.stopPropagation(); event.preventDefault(); void draft.flush(true);
      }
    }} />;
}

const labels = {
  clean: 'client.projectBrowser.autoSaveFiles',
  dirty: 'client.projectBrowser.unsaved',
  saving: 'client.projectBrowser.saving',
  saved: 'client.gitStaging.saved',
  failed: 'client.projectBrowser.unsaved',
} as const;

function SaveStatus({ state }: { state: SaveState }) {
  return <span className="git-diff-edit-status" role="status" data-state={state}>
    <GitIcon name={state === 'saved' ? 'check' : 'save'} />{t(labels[state])}
  </span>;
}

export function SourceEditor({ jump, connected, onReturn, ...options }: Props) {
  const { draft, path, inline } = jump;
  const { state, error } = useSyncExternalStore(draft.subscribe, draft.snapshot);
  const failed = state === 'failed' || (!connected && draft.dirty);
  const back = useRef<HTMLButtonElement>(null);
  const controls = <div className="git-tools-row git-diff-edit-footer">
    {!inline && <strong>{path}</strong>}
    {draft.file.readOnly ? <span className="git-tools-muted">{t('client.projectBrowser.readOnly')}</span>
      : <SaveStatus state={state} />}
    {!draft.file.readOnly && (!inline || failed) && <Button type="primary"
      disabled={!connected || !draft.dirty || state === 'saving'}
      icon={<GitIcon name="save" size={15} />} onClick={() => failed ? void draft.flush(true) : onReturn()}>
      {t('client.gitStaging.save')}</Button>}
    <Popconfirm title={t('client.gitStaging.leaveEditor')} disabled={!failed} overlayStyle={{ maxWidth: 400 }}
      okText={t('client.git.rollBack')} cancelText={t('client.accounts.cancel')} onConfirm={() => onReturn(true)}>
      <Button data-git-back ref={back} icon={<GitIcon name="back" size={15} />}
        onClick={failed ? undefined : () => onReturn()}>{t('client.gitStaging.return')}</Button>
    </Popconfirm>
  </div>;
  const warning = error != null && <div className="git-tools-message git-tools-danger" role="alert">
    {displayError(error)}
  </div>;
  if (inline) return <>
    <CurrentVersion {...options} draft={draft} point={inline} path={path} />
    <div className="git-diff-actions">{warning}{controls}</div>
  </>;
  return <div className="git-tools-stack" onKeyDown={event => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    back.current?.click();
  }}>
    {controls}
    {warning}
    <SourceText {...jump} />
  </div>;
}
