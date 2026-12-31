import { displayError, displayText, t } from '../../localization/browserClient';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Button, Popover, Spin, theme, type PopoverProps } from 'antd';
import { GitIcon } from './GitIcon';
import { label, type Page } from '../workspace/model';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { GIT_ACTIONS, gitSyncCounts } from '../../remote-chat/gitActions';
import type { GitAction, GitClient } from '../../remote-chat/gitTypes';
import { GitBranchMenu, GitSyncMenu } from './GitToolbarMenu';
import { GitUpdateStatus } from './GitUpdateStatus';
import type { ProjectActivity } from '../project/ProjectStatus';
import '../sync/branchMenu.less';

const SyncDialogs = lazy(() => import('../sync/SyncDialogs'));

const MENU_POPOVER_PROPS: PopoverProps = {
  trigger: 'click', arrow: false, destroyOnHidden: true,
  // Edge-aligned popovers must also shift when neither side fits inside a narrow drawer.
  align: { offset: [0, 4], overflow: { adjustX: true, adjustY: true, shiftX: true } },
  rootClassName: 'git-toolbar-popover',
  // Keep the popup within the Git drawer so it inherits the workspace theme and visibility.
  getPopupContainer: trigger => trigger.closest<HTMLElement>('.git-toolbar-container') ?? trigger,
  styles: { body: { padding: 0, background: 'transparent', boxShadow: 'none' } },
};
type ToolbarMenu = 'branches' | Exclude<GitAction, 'switch'>;

/** An inaccessible folder can still be retried. Never infer its state from translated error text. */
export function showGitSetup(panel: RemoteGit, connected: boolean) {
  return Boolean(connected && panel.cwd && !panel.changes && (panel.error || panel.syncDialog?.mode === 'setup'));
}

function GitSetup({ panel, refresh }: { panel: RemoteGit; refresh: () => void }) {
  const folder = panel.cwd.split(/[\\/]/).filter(Boolean).at(-1);
  const { token } = theme.useToken();
  return <div className="git-project-empty" style={{ fontSize: token.fontSize, lineHeight: token.lineHeight }}>
    <div className="git-setup-content">
    <span className="git-setup-icon"><GitIcon name="branch" /></span>
    {folder && <strong>{folder}</strong>}
    <code>{panel.cwd}</code>
    {panel.error && <p role="alert">{displayError(panel.error)}</p>}
    <div className="git-setup-actions">
      {panel.syncClient && <Button type="primary" disabled={panel.busy} aria-haspopup="dialog"
        onClick={() => panel.requestSync('setup')}>{t('client.gitSync.setup')}</Button>}
      <Button disabled={panel.busy} icon={<GitIcon name="refresh" />} onClick={refresh}>
        {t('client.git.refreshGit')}
      </Button>
    </div>
    {!panel.syncClient && <p>{t('client.gitSync.unavailable')}</p>}
  </div></div>;
}

function ProjectName({ panel, openTool, disabled }: {
  panel: RemoteGit; openTool?: (page: Page) => void; disabled: boolean;
}) {
  const name = panel.cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? panel.cwd;
  if (!name) return null;
  const initials = name.split(/[-_.\s]+/).filter(Boolean).map(word => Array.from(word)[0]);
  const badge = (initials.length > 1 ? initials[0] + initials.at(-1) : Array.from(name).slice(0, 2).join(''));
  const title = <><span className="git-project-mark" aria-hidden>{badge.toUpperCase()}</span>
    <span className="git-project-name">{name}</span></>;
  return openTool ? <button type="button" className="git-project" title={panel.cwd} aria-label={label('trees')}
    aria-haspopup="dialog" disabled={disabled} onClick={() => openTool('trees')}>{title}<GitIcon name="down" /></button>
    : <span className="git-project" title={panel.cwd}>{title}</span>;
}

export function GitToolbar({ panel, connected, onRefresh, source, active = true, openTool }: {
  panel: RemoteGit; connected: boolean; onRefresh?: () => void;
  source?: GitClient; active?: boolean;
  openTool?: (page: Page) => void;
}) {
  const [menu, setMenu] = useState<ToolbarMenu | null>(null);
  const [query, setQuery] = useState('');
  const [job, setJob] = useState<ProjectActivity>();
  const disabled = panel.busy || !connected || !panel.changes;
  const extended = Boolean(panel.syncClient && panel.repository?.syncVersion === 1);
  const counts: Partial<Record<GitAction, number>> = extended && (panel.repository?.repositories?.length ?? 0) > 1
    && panel.repository
    ? { pull: panel.repository.behind, push: panel.repository.ahead } : gitSyncCounts(panel.repository);
  const close = () => setMenu(null);
  useEffect(() => {
    if (!active) setMenu(null);
  }, [active]);
  const changeMenu = (target: ToolbarMenu, open: boolean) => {
    setMenu(current => open ? target : current === target ? null : current);
  };
  const refresh = () => { panel.setDetail(null); onRefresh?.(); void panel.refresh(); };
  // Keep a running worker's owner mounted across backgrounding and the
  // setup/regular toolbar switch. The modal and its watch are suspended.
  const dialogs = (active || job) && panel.syncDialog && panel.syncClient &&
    <Suspense key="sync" fallback={<Spin size="small" />}>
      <SyncDialogs key={JSON.stringify(panel.syncDialog)} panel={panel} source={source ?? panel.client}
        sync={panel.syncClient} dialog={panel.syncDialog} connected={active && connected} onRefresh={onRefresh}
        active={active} job={job} setJob={setJob} />
    </Suspense>;
  if (showGitSetup(panel, connected)) return <><GitSetup panel={panel} refresh={refresh} />{dialogs}</>;
  return <><div className="git-toolbar-container" onKeyDown={event => {
    if (event.key === 'Escape' && menu) { event.stopPropagation(); close(); }
  }}>
    <div className="git-toolbar">
      {panel.fileList.compact && <ProjectName panel={panel} openTool={openTool} disabled={disabled} />}
      <div className="git-branch-slot">
        <Popover {...MENU_POPOVER_PROPS} placement="bottomLeft" open={menu === 'branches'}
          onOpenChange={open => changeMenu('branches', open)}
          content={<GitBranchMenu panel={panel} disabled={disabled} onClose={close}
            query={query} onQueryChange={setQuery} />}>
          <button className="git-branch" type="button" aria-label={t('client.git.switchBranch')} disabled={disabled}
            aria-expanded={menu === 'branches'}>
            <GitIcon name="branch" /><span>{panel.changes?.branch ?? t('client.git.detachedHead')}</span>
            <GitIcon name="down" />
          </button>
        </Popover>
      </div>
      <div className="git-toolbar-actions">
        {GIT_ACTIONS.map(item => {
          const count = counts[item.action];
          const open = menu === item.action;
          const label = displayText(item.label);
          if (extended) return <button key={item.action} type="button" aria-label={label}
            title={label} disabled={disabled} aria-haspopup="dialog"
            className={count !== undefined ? 'git-counted-action' : undefined}
            aria-description={count !== undefined ? t('client.git.commitsToSync', { count }) : undefined}
            aria-expanded={panel.syncDialog?.mode === item.action}
            onClick={() => { close(); panel.requestSync(item.action); }}>
            <GitIcon name={item.action} />
            {count !== undefined && <span className="git-action-count" aria-hidden="true">{count}</span>}
          </button>;
          return <Popover key={item.action} {...MENU_POPOVER_PROPS} placement="bottomRight" open={open}
            onOpenChange={value => changeMenu(item.action, value)}
            content={<GitSyncMenu panel={panel} disabled={disabled} onClose={close} action={item.action} />}>
            <button type="button" aria-label={displayText(item.label)} disabled={disabled}
              title={open ? undefined : displayText(item.label)}
              className={count !== undefined ? 'git-counted-action' : undefined}
              aria-description={count !== undefined ? t('client.git.commitsToSync', { count }) : undefined}
              aria-expanded={open}><GitIcon name={item.action} />
              {count !== undefined && <span className="git-action-count" aria-hidden="true">{count}</span>}</button>
          </Popover>;
        })}
        {openTool && <button type="button" aria-label={label('prs')} title={label('prs')} aria-haspopup="dialog"
          disabled={disabled} onClick={() => { close(); openTool('prs'); }}><GitIcon name="request" /></button>}
        {!panel.fileList.compact && <button type="button" aria-label={t('client.git.rollBackSelectedFiles')}
          title={t('client.git.rollBackSelectedFiles')}
          disabled={disabled || !Object.keys(panel.selected).length || panel.changes?.files.some(file =>
            file.conflict || (file.submodule && panel.selected[file.path]))}
          onClick={() => { close(); panel.requestFileAction('rollback'); }}><GitIcon name="rollback" /></button>}
        {(!panel.fileList.compact || panel.tab !== 'changes') && <button type="button"
          aria-label={t('client.git.refreshGit')} title={t('client.git.refreshGit')}
          disabled={panel.busy || !connected}
          onClick={refresh}>
          <GitIcon name="refresh" /></button>}
      </div>
    </div>
  </div><GitUpdateStatus panel={panel} connected={connected} />
    {dialogs}
  </>;
}
