import { GitIcon } from '../views/GitIcon';
import { t } from '../../localization/browserClient';
import { hasStaged } from '../../remote-chat/gitExtras/staging';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { changeStaging, stageable } from './model';

export function StagingActions({ panel, connected }: { panel: RemoteGit; connected: boolean }) {
  const files = panel.changes?.files ?? [];
  const chosen = files.filter(file => file.version === panel.selected[file.path]);
  const staged = files.filter(file => !file.conflict && hasStaged(file));
  const disabled = !connected || panel.busy || files.some(file => file.conflict);
  return <div className="git-stage-actions">
    <button className="git-icon" type="button" disabled={disabled || !staged.length}
      title={t('client.gitStaging.onlyStaged')} aria-label={t('client.gitStaging.onlyStaged')}
      onClick={() => { panel.clearParts(); panel.replaceSelection(staged); }}>
      <GitIcon name="check" />
    </button>
    {(['stage', 'unstage'] as const).map(action => {
      const label = t(action === 'stage' ? 'client.gitStaging.stageSelected' : 'client.gitStaging.unstageSelected');
      return <button key={action} className="git-icon" type="button" title={label} aria-label={label}
        disabled={disabled || !stageable(chosen, action).length}
        onClick={() => void changeStaging(panel, chosen, action)}>
        <GitIcon name={action === 'stage' ? 'add' : 'remove'} />
      </button>;
    })}
  </div>;
}
