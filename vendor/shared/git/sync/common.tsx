import { Button, ConfigProvider, Modal, Spin } from 'antd';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { displayError, t } from '../../localization/browserClient';
import type { GitClient, GitRepositoryEntry } from '../../remote-chat/gitTypes';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { SyncClient, SyncDialog, SyncMethod, SyncRequest } from '../../remote-chat/gitExtras/sync';
import { keepProjectOpen, ProjectActivityContext, ProjectStatus, type ProjectActivity } from '../project/ProjectStatus';
import { useGitTheme } from '../views/gitTheme';

export interface SyncProps {
  panel: RemoteGit;
  active: boolean;
  job?: ProjectActivity;
  setJob: (value?: ProjectActivity) => void;
  connected: boolean;
  sync: SyncClient;
  source: GitClient;
  dialog: SyncDialog;
  onRefresh?: () => void;
}

export const entriesFor = (panel: RemoteGit): GitRepositoryEntry[] => panel.repository?.repositories
  ?? [{ root: panel.changes?.root || panel.cwd, path: '', available: true }];

export function repoName(entry: GitRepositoryEntry) {
  return entry.path || entry.root.split(/[\\/]/).filter(Boolean).at(-1) || entry.root;
}

export function initialRoot(props: SyncProps) {
  const { dialog, panel } = props;
  const root = dialog.root ?? (panel.tab === 'history' ? panel.historyRepository : panel.changes?.root);
  const entries = entriesFor(panel);
  return entries.find(item => item.available && item.root === root)?.root ?? entries[0].root;
}

function ProjectFooter({ job, connected }: { job: ProjectActivity; connected: boolean }) {
  const { running, cancel, refresh } = job;
  return <div className="git-tools-row git-sync-project">
    <div className="git-tools-message"><ProjectStatus running={running} /></div>
    <div className="git-tools-row">
      <Button disabled={!connected || running.cancelling} onClick={cancel}>{t('client.accounts.cancel')}</Button>
      {running.manual && <Button type="primary" disabled={!connected || running.refreshing} onClick={refresh}>
        {t('client.accounts.refreshStatus')}</Button>}
    </div>
  </div>;
}

export function SyncFrame({ host, title, footer, children }: {
  host: SyncProps; title: string; footer?: ReactNode; children: ReactNode;
}) {
  const { panel, connected, job, setJob } = host;
  const theme = useGitTheme();
  const busy = panel.busy || !!job;
  const actions = job ? <ProjectFooter job={job} connected={connected} /> : <>
    <Button disabled={panel.busy} onClick={panel.closeSync}>{t('client.projectBrowser.close')}</Button>{footer}
  </>;
  return <ConfigProvider button={{ autoInsertSpace: false }}>
    <Modal centered open={host.active} forceRender={!!job} width={740}
      className="git-tools-modal git-sync-dialog" style={theme}
      title={title} onCancel={busy ? undefined : panel.closeSync} maskClosable={false}
      wrapProps={job ? { onKeyDownCapture: keepProjectOpen } : undefined}
      keyboard={!busy} closable={!busy} footer={actions}>
      <fieldset disabled={!connected || busy} className="git-sync-content git-tools-stack">
        {!connected && <p className="git-tools-message">{t('client.git.connectToYourComputerToUseGit')}</p>}
        <ProjectActivityContext.Provider value={setJob}>{children}</ProjectActivityContext.Provider>
      </fieldset>
    </Modal>
  </ConfigProvider>;
}

export function MethodPicker({ method, setMethod, disabled }: {
  method: SyncMethod; setMethod: (method: SyncMethod) => void; disabled?: boolean;
}) {
  return <label className="git-sync-field"><span>{t('client.git.updateMethod')}</span>
    <select value={method} disabled={disabled} onChange={event => setMethod(event.target.value as SyncMethod)}>
      <option value="merge">{t('client.git.merge')}</option>
      <option value="rebase">{t('client.git.rebase')}</option>
      <option value="ffOnly">{t('client.gitSync.ffOnly')}</option>
    </select>
  </label>;
}

export function Feedback({ error }: { error: string }) {
  return error ? <div className="git-tools-message git-tools-danger" role="alert">{displayError(error)}</div> : null;
}

export function Progress() {
  return <div className="git-tools-row" role="status"><Spin size="small" />{t('client.projectBrowser.loading')}</div>;
}

export function useSyncWrite({ panel, connected, sync, onRefresh }: SyncProps) {
  const [error, setError] = useState('');
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const run = (root: string, request: SyncRequest, after?: () => void) => {
    if (panel.busy || !connected) return;
    setError('');
    void panel.runGitTask(async () => {
      try {
        const result = await sync(root, request);
        if (result.kind !== 'done') throw new Error('client.gitSync.unavailable');
        if (active.current) after?.();
      } catch (error) {
        if (active.current) setError(displayError(error));
        throw error;
      } finally { onRefresh?.(); }
    }, 'client.gitSync.updated');
  };
  return { run, error, clear: () => setError(''), disabled: !connected || panel.busy };
}
export type Writer = ReturnType<typeof useSyncWrite>;

/** Render only the result that belongs to the current project and query, including the first frame. */
export function useQuery<T>(input: object, load: () => Promise<T>) {
  const key = JSON.stringify(input);
  const [version, refresh] = useState(0);
  const [state, set] = useState<{ key: string; version: number; value?: T; error?: string }>();
  const request = useRef(load);
  request.current = load;
  useEffect(() => {
    let current = true;
    request.current().then(value => { if (current) set({ key, version, value }); })
      .catch(error => { if (current) set({ key, version, error: displayError(error) }); });
    return () => { current = false; };
  }, [key, version]);
  const latest = state?.key === key && state.version === version ? state : undefined;
  return { value: latest?.value, error: latest?.error ?? '', refresh: () => refresh(value => value + 1) };
}
