import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { GIT_ACTIONS } from '../../remote-chat/gitActions';
import type { GitAction } from '../../remote-chat/gitTypes';
import { displayText, t } from '../../localization/browserClient';
import { Button } from 'antd';
import { GitBranch, GitFork, Network, Tag } from 'lucide-react';
import type { SyncMode } from '../../remote-chat/gitExtras/sync';

const MANAGEMENT = [
  { mode: 'branches', label: 'client.gitSync.branches', icon: GitBranch },
  { mode: 'tags', label: 'client.gitSync.tags', icon: Tag },
  { mode: 'remotes', label: 'client.gitSync.remotes', icon: Network },
  { mode: 'mappings', label: 'client.gitSync.mappings', icon: GitFork },
] as const;

interface MenuProps {
  panel: RemoteGit;
  disabled: boolean;
  onClose: () => void;
}

export function GitBranchMenu({ panel, disabled, onClose, query, onQueryChange }: MenuProps & {
  query: string; onQueryChange: (query: string) => void;
}) {
  const branch = panel.changes?.branch ?? t('client.git.detachedHead');
  const selection = panel.repository?.upstream ? `${branch} → ${panel.repository.upstream}` : branch;
  const manage = panel.syncClient && panel.repository?.syncVersion === 1;
  const open = (mode: SyncMode) => { onClose(); panel.requestSync(mode); };
  return <div className="git-menu" role="region" aria-label={t('client.git.switchBranch')}>
    {manage && <div className="git-management-grid">
      {MANAGEMENT.map(({ mode, label, icon: Icon }) => <Button key={mode} type="text"
        disabled={disabled} icon={<Icon size={15} />} onClick={() => open(mode)}>{t(label)}</Button>)}
    </div>}
    <div className="git-menu-heading"><strong>{t('client.git.switchBranch')}</strong></div>
    {manage && (panel.repository?.repositories?.length ?? 0) > 1 && <p>
      {t('client.gitSync.quickSwitch', { repository: panel.changes?.root ?? panel.cwd })}</p>}
    <input aria-label={t('client.git.searchBranches')} placeholder={t('client.git.searchBranches')} value={query}
      onChange={event => onQueryChange(event.target.value)} />
    <div className="git-branch-list">{panel.repository?.branches.filter(item =>
      item.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
      .map(item => <button key={item.ref} type="button"
        disabled={disabled || item.occupied || (!item.remote && item.name === panel.changes?.branch)}
        onClick={() => { onClose(); void panel.action('switch', item.ref); }}>
        <span>{item.name}</span><small>{t(item.occupied ? 'client.git.usedByAnotherWorktree'
          : item.remote ? 'client.git.remote' : 'client.git.local')}
          {!item.remote && item.name === panel.changes?.branch ? ' ✓' : ''}</small></button>)}</div>
    <p className="git-current-branch">{t('client.git.currentSelection', { branch: selection })}</p>
  </div>;
}

export function GitSyncMenu({ panel, disabled, onClose, action }: MenuProps & {
  action: Exclude<GitAction, 'switch'>;
}) {
  const repository = panel.repository;
  const item = GIT_ACTIONS.find(item => item.action === action)!;
  const updating = action === 'pull' || action === 'update';
  return <div className="git-menu" role="region" aria-label={t('client.git.syncProject')}>
    <div className="git-menu-heading"><strong>{t('client.git.syncProject')}</strong></div>
    <strong>{displayText(item.label)}</strong>
    <p>{updating ? t('client.gitUpdate.hint') : displayText(item.hint)}</p>
    {repository?.repositories && repository.repositories.length > 1 && action !== 'fetch' &&
      <p>{t(action === 'push' ? 'client.gitSync.legacyScope' : 'client.gitSync.legacyUpdate')}</p>}
    <p>{t('client.git.currentBranch')}：{panel.changes?.branch ?? 'HEAD'}<br />
      {t('client.git.trackedBranch')}：{repository?.upstream ?? t('client.accounts.notSet')}</p>
    {updating && <label className="git-strategy">{t('client.git.updateMethod')}
      <select aria-label={t('client.git.updateMethod')} value={panel.strategy}
        onChange={event => panel.setStrategy(event.target.value === 'rebase' ? 'rebase' : 'merge')}>
        <option value="merge">{t('client.git.merge')}</option><option value="rebase">{t('client.git.rebase')}</option>
      </select></label>}
    {updating && !!panel.changes?.files.length && <p>{t('client.gitUpdate.autoSave')}</p>}
    {!repository?.remotes.length && <p>{t('client.git.addARemoteRepositoryOnYourComputerFirst')}</p>}
    <button type="button" className="git-submit" disabled={disabled || !repository?.remotes.length
      || (action !== 'fetch' && !repository.upstream)
      || (updating && (!!panel.changes?.integration || panel.changes?.files.some(file => file.conflict)))}
      onClick={() => { onClose(); void panel.action(action); }}>
      {t('client.git.run', { action: displayText(item.label) })}</button>
  </div>;
}
