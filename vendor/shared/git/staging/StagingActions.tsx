import { Button } from 'antd';
import { CheckCheck, Minus, Plus } from 'lucide-react';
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
    <Button size="small" type="text" icon={<CheckCheck size={15} />} disabled={disabled || !staged.length}
      onClick={() => { panel.clearParts(); panel.replaceSelection(staged); }}>
      {t('client.gitStaging.onlyStaged')}
    </Button>
    {(['stage', 'unstage'] as const).map(action => {
      const Icon = action === 'stage' ? Plus : Minus;
      const label = t(action === 'stage' ? 'client.gitStaging.stageSelected' : 'client.gitStaging.unstageSelected');
      return <Button key={action} size="small" type="text" icon={<Icon size={15} />} title={label} aria-label={label}
        disabled={disabled || !stageable(chosen, action).length}
        onClick={() => void changeStaging(panel, chosen, action)}>
        {t(action === 'stage' ? 'client.gitStaging.stage' : 'client.gitStaging.unstage')}
      </Button>;
    })}
  </div>;
}
