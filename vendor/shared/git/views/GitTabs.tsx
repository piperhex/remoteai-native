import { GitIcon } from './GitIcon';
import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { t } from '../../localization/browserClient';
import type { GitTab, RemoteGit } from '../../remote-chat/useRemoteGit';

const tabs = [
  ['changes', 'client.gitStaging.commit'],
  ['shelf', 'client.gitStaging.shelfTab'],
  ['stash', 'client.gitStaging.stashTab'],
  ['history', 'client.gitStaging.logTab'],
] as const;

interface Props {
  panel: RemoteGit;
  children?: ReactNode;
  onHide?: () => void;
}

export function GitTabs({ panel, children, onHide }: Props) {
  const id = useId();
  const select = (tab: GitTab) => {
    panel.setDetail(null);
    panel.setTab(tab);
  };
  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex(([key]) => key === panel.tab);
    const positions: Record<string, number> = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length,
      Home: 0, End: tabs.length - 1,
    };
    const target = tabs[positions[event.key]];
    if (!target || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    select(target[0]);
    document.getElementById(`${id}-${target[0]}`)?.focus();
  };
  return <div className="git-tab-bar">
    <div className="git-tabs" role="tablist" aria-label={t('client.git.gitView')} onKeyDown={navigate}>
      {tabs.map(([key, label]) => {
        const selected = panel.tab === key;
        const description = key === 'changes' && panel.changes
          ? t('client.gitStaging.fileCount', { count: panel.changes.files.length }) : undefined;
        return <button type="button" role="tab" key={key} id={`${id}-${key}`} data-view={key}
          aria-selected={selected} tabIndex={selected ? 0 : -1} aria-description={description}
          title={key === 'history' ? t('client.git.history') : description} onClick={() => select(key)}>
          {t(label)}
        </button>;
      })}
    </div>
    <div className="git-tab-actions">
      {children}
      {onHide && <button className="git-icon" type="button" title={t('client.git.minimizeGit')}
        aria-label={t('client.git.minimizeGit')} onClick={onHide}><GitIcon name="remove" /></button>}
    </div>
  </div>;
}
