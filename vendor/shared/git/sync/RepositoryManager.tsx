import { Button, Popconfirm } from 'antd';
import { GitIcon } from '../views/GitIcon';
import { useState } from 'react';
import { t } from '../../localization/browserClient';
import { inspectSync, snapshotOf, type SyncRef } from '../../remote-chat/gitExtras/sync';
import { entriesFor, Feedback, initialRoot, Progress, repoName, SyncFrame, type SyncProps,
  useQuery, useSyncWrite } from './common';
import { Mappings, Remotes, type SettingsProps } from './Settings';
import { ReferenceManager } from './ReferenceManager';

const TABS = [
  ['branches', 'client.gitSync.branches'], ['tags', 'client.gitSync.tags'],
  ['remotes', 'client.gitSync.remotes'], ['mappings', 'client.gitSync.mappings'],
] as const;
type Page = (typeof TABS)[number][0];

function initialPage({ dialog }: SyncProps): Page {
  if (dialog.mode === 'createTag' || dialog.mode === 'tags') return 'tags';
  if (dialog.mode === 'remotes' || dialog.mode === 'mappings') return dialog.mode;
  return 'branches';
}

export function RepositoryManager(host: SyncProps) {
  const [root, setRoot] = useState(() => initialRoot(host));
  const [page, setPage] = useState<Page>(() => initialPage(host));
  const [createFrom, setCreateFrom] = useState(host.dialog.commit);
  const [removed, setRemoved] = useState<SyncRef>();
  const writer = useSyncWrite(host);
  const entries = entriesFor(host.panel);
  const { value: repo, error, refresh } = useQuery({ root }, () => inspectSync(host.sync, root));
  const options = repo && { host, repo, writer, refresh };
  const switchPage = (next: Page) => {
    writer.clear(); setPage(next); setCreateFrom(undefined); setRemoved(undefined);
  };
  return <SyncFrame host={host} title={t('client.gitSync.manage')}>
    <div className="git-tools-row git-sync-tools">
      <label className="git-sync-field"><span>{t('client.git.gitRepository')}</span>
        <select value={root} onChange={event => { switchPage(page); setRoot(event.target.value); }}>
          {entries.map(item => <option key={item.root} value={item.root} disabled={!item.available}>
            {repoName(item)}</option>)}
        </select>
      </label>
      <Button icon={<GitIcon name="refresh" size={14} />} disabled={writer.disabled}
        onClick={() => { writer.clear(); refresh(); }}>{t('client.git.refreshGit')}</Button>
    </div>
    <div className="git-tools-row git-sync-tabs">
      {TABS.map(([tab, label]) => <Button type={page === tab ? 'primary' : 'text'}
        key={tab} aria-pressed={page === tab} onClick={() => switchPage(tab)}
        disabled={writer.disabled}>{t(label)}</Button>)}
    </div>
    <Feedback error={error || writer.error} />
    {!repo && !error && <Progress />}
    {options && <div key={root + page} className="git-tools-stack">
      {page === 'remotes' && <Remotes {...options} />}
      {page === 'mappings' && <Mappings {...options} />}
      {removed && <UndoRemoval {...options} removed={removed} reset={() => setRemoved(undefined)} />}
      {(page === 'branches' || page === 'tags') &&
        <ReferenceManager {...options} tags={page === 'tags'} createFrom={createFrom}
          onBack={() => setCreateFrom(undefined)} onRemove={setRemoved} />}
    </div>}
  </SyncFrame>;
}

function UndoRemoval({ repo, writer, refresh, removed, reset }: SettingsProps & {
  removed: SyncRef; reset: () => void;
}) {
  return <div className="git-sync-note git-tools-row">
    <span>{t('client.gitSync.deleted', { name: removed.name })}</span>
    <Popconfirm title={removed.name} overlayStyle={{ maxWidth: 400 }} cancelText={t('client.accounts.cancel')}
      okText={t('client.gitSync.restore')} onConfirm={() => writer.run(repo.root, {
        action: 'restore', reference: removed.ref, id: removed.id, snapshot: snapshotOf(repo),
      }, () => { reset(); refresh(); })}>
      <Button disabled={writer.disabled}>{t('client.gitSync.restore')}</Button>
    </Popconfirm>
  </div>;
}
