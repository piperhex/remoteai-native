import { Button } from 'antd';
import { useState } from 'react';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { fileOwner, localPath } from '../../remote-chat/gitWorkspaceModel';
import { t } from '../../localization/browserClient';
import { GitConflictEditor } from './GitConflictEditor';
import { ConflictControls } from '../timeline/ConflictControls';

export function GitConflicts({ panel, connected }: { panel: RemoteGit; connected: boolean }) {
  const [target, setTarget] = useState<{ root: string; path?: string }>();
  const conflicts = panel.changes?.files.filter(file => file.conflict) ?? [];
  const integration = panel.changes?.integration;
  const disabled = panel.busy || !connected;
  const location = (path?: string) => {
    const states = panel.changes?.workspaces ?? [];
    const repository = states.find(item => item.integration) ?? states.find(item => item.files.some(f => f.conflict));
    const entries = panel.changes?.repositories?.filter(entry => entry.available) ?? [];
    const owner = path && entries.length ? fileOwner(entries, path) : undefined;
    return { root: owner?.root ?? repository?.root ?? panel.changes?.root ?? panel.cwd,
      path: owner && path ? localPath(owner, path) : path };
  };
  const active = target ?? (panel.wholeFilePath ? location(panel.wholeFilePath) : null);
  const manage = (path?: string) => { panel.closeConflict(); setTarget(location(path)); };
  return <>
    {(conflicts.length > 0 || (integration && integration.kind !== 'stash')) && <div className="git-conflict-banner">
      <p>{t(conflicts.length ? 'client.gitConflict.banner' : 'client.gitConflict.ready', { count: conflicts.length })}</p>
      {conflicts.length ? <Button disabled={disabled} onClick={() => void panel.openConflict(conflicts[0].path)}>
        {t('client.gitConflict.resolve')}</Button> : <Button type="primary" disabled={disabled}
        onClick={() => void panel.continueIntegration()}>
        {t(integration?.kind === 'rebase' ? 'client.gitConflict.continueRebase' : 'client.gitConflict.continue')}</Button>}
      {panel.timeline.available && <Button disabled={disabled} onClick={() => manage()}>
        {t('client.gitTimeline.conflicts')}</Button>}
    </div>}
    {panel.conflictPath && <GitConflictEditor panel={panel} connected={connected}
      manage={panel.timeline.available ? () => manage(panel.conflictPath ?? undefined) : undefined} />}
    {active && panel.timeline.enabled && <ConflictControls panel={panel} initial={active}
      close={() => { panel.closeConflict(); setTarget(undefined); }} />}
  </>;
}
