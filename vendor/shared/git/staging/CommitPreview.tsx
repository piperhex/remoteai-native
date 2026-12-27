import { Button, Modal, Spin } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { displayError, t } from '../../localization/browserClient';
import type { CommitWarning } from '../../remote-chat/gitExtras/staging';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { useGitTheme } from '../views/gitTheme';
import { previewCommit, type PreviewGroup } from './model';
import { ProjectChecks } from './ProjectChecks';

export type PreviewMode = 'commit' | 'push' | 'preview';

interface Props {
  panel: RemoteGit;
  mode: PreviewMode;
  close: () => void;
  submit: (push: boolean) => void;
}

const warningLabels = {
  detached: 'client.gitStaging.detached',
  conflictMarker: 'client.gitStaging.conflictMarker',
  whitespace: 'client.gitStaging.whitespace',
  todo: 'client.gitStaging.todo',
  crlf: 'client.gitStaging.crlf',
  largeFile: 'client.gitStaging.largeFile',
  published: 'client.gitStaging.published',
} as const satisfies Record<CommitWarning, string>;

function Preview({ group }: { group: PreviewGroup }) {
  return <section className="git-tools-stack">
    <strong>{group.entry.path || group.entry.root}</strong>
    {group.warnings.length ? <ul className="git-staging-warnings git-tools-message git-tools-danger">
      {group.warnings.map(warning => <li key={warning}>{t(warningLabels[warning])}</li>)}
    </ul> : <span className="git-tools-muted">{t('client.gitStaging.clean')}</span>}
    {group.truncated && <span className="git-tools-message">{t('client.git.thisDiffIsLargeOnlyPartOfItIsShown')}</span>}
    <pre className="git-tools-scroll git-tools-code">{group.text || t('client.git.noTextDiffToDisplay')}</pre>
  </section>;
}

function signature(panel: RemoteGit) {
  return JSON.stringify([panel.commitSnapshot(), panel.message, panel.autoMessage]);
}

export function CommitPreview({ panel, mode, close, submit }: Props) {
  const initial = useRef(panel);
  const theme = useGitTheme();
  const [groups, setGroups] = useState<PreviewGroup[]>();
  const [error, setError] = useState('');
  const [checking, setChecking] = useState<Set<string>>(new Set());
  const onBusy = useCallback((root: string, busy: boolean) => setChecking(current => {
    if (current.has(root) === busy) return current;
    const next = new Set(current);
    if (busy) next.add(root); else next.delete(root);
    return next;
  }), []);
  const stale = signature(initial.current) !== signature(panel);
  const published = groups?.some(group => group.warnings.includes('published'));
  const push = mode === 'push';
  const canSubmit = !!groups && !stale && !published && !checking.size
    && (push ? panel.canCommitAndPush : panel.canCommit);
  const { parts, amend } = panel.commitSnapshot().selection ?? {};
  const confirm = !!parts?.length || panel.mixedSelected || amend || mode === 'preview'
    || groups?.some(group => group.warnings.length || group.truncated);
  const advance = useRef(false);
  useEffect(() => {
    let valid = true;
    previewCommit(initial.current)
      .then(result => { if (valid) setGroups(result); })
      .catch(reason => { if (valid) setError(displayError(reason)); });
    return () => { valid = false; };
  }, []);
  useEffect(() => {
    if (!canSubmit || advance.current || confirm) return;
    advance.current = true;
    submit(push);
  }, [canSubmit, confirm, push, submit]);
  return <Modal open centered width={780} title={t('client.gitStaging.preview')}
    className="git-tools-modal git-commit-preview"
    style={theme} onCancel={close} footer={<>
      <Button onClick={close}>{t('client.accounts.cancel')}</Button>
      <Button type="primary" disabled={!canSubmit || !!error} onClick={() => submit(push)}>
        {push ? t('client.gitStaging.previewNext')
          : t('client.git.commitFiles', { count: Object.keys(panel.selected).length })}
      </Button></>}>
    <div className="git-tools-stack">
      {!groups && !error && <Spin />}
      {error && <p role="alert" className="git-tools-message git-tools-danger">{error}</p>}
      {stale && <p role="alert" className="git-tools-message git-tools-danger">
        {t('client.gitStaging.stalePreview')}</p>}
      {amend && <div className="git-tools-message git-tools-danger">{t('client.gitStaging.amendWarning')}</div>}
      {panel.mixedSelected && <div className="git-tools-message">{t('client.gitStaging.mixedHint')}</div>}
      {groups?.some(group => group.entry.path && !group.entry.independent)
        && <p className="git-tools-message">{t('client.gitStaging.ancestorHint')}</p>}
      {groups && <strong>{t('client.gitStaging.checks')}</strong>}
      {groups?.map(group => <div key={group.entry.root} className="git-tools-stack">
        <Preview group={group} />
        {confirm && panel.client.checks && <ProjectChecks client={panel.client.checks} root={group.entry.root}
          enabled={panel.canGenerateMessage && !stale} onBusy={onBusy} />}
      </div>)}
    </div>
  </Modal>;
}
