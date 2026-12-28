import { Dropdown, message } from 'antd';
import { useEffect, useState } from 'react';
import { useGitHost } from '../workspace/host';
import { t } from '../../localization/browserClient';
import { GitIcon, type GitIconName } from '../views/GitIcon';
import { Tool } from './DiffDialog';
import type { Comparison } from './model';

export interface Preferences {
  split?: boolean;
  words: boolean;
  ignore: boolean;
  synced: boolean;
  wrap: boolean;
}

export function useViewOptions() {
  const [view, update] = useState<Preferences>(() => ({
    words: true, ignore: false, synced: true, wrap: window.innerWidth < 700,
  }));
  return { view, change: (patch: Partial<Preferences>) => update(current => ({ ...current, ...patch })) };
}

interface ViewerChoice {
  labels: [string, string];
  icon: GitIconName;
  selected: boolean;
  onChange: (state: boolean) => void;
}

function Choice({ labels, icon, selected, onChange }: ViewerChoice) {
  const active = selected ? '1' : '0';
  const label = labels[Number(selected)];
  return <Dropdown trigger={['click']} placement="bottom" overlayClassName="git-diff-menu"
    menu={{ selectable: true, selectedKeys: [active], onClick: ({ key }) => onChange(key === '1'),
      items: labels.map((value, index) => ({ key: String(index), label: value,
        icon: <GitIcon name="accept" className={String(index) === active ? '' : 'git-diff-no-check'} /> })) }}>
    <button className="git-diff-choice" type="button" title={label} aria-label={label} aria-haspopup="menu">
      <GitIcon name={icon} className="git-diff-compact-icon" /><span>{label}</span><GitIcon name="down" />
    </button>
  </Dropdown>;
}

function CopyDiff({ text }: { text: string }) {
  const host = useGitHost();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timeout);
  }, [copied]);
  const copy = async () => {
    try { await host.copy(text); setCopied(true); }
    catch {
      void message.error({ content: t('client.chat.copyFailedSelectTheTextAndCopyItManually'),
        style: { maxWidth: 400, marginInline: 'auto' } });
    }
  };
  return <Tool icon={copied ? 'accept' : 'copy'} run={() => void copy()} disabled={!text}
    label={t(copied ? 'client.chat.copied' : 'client.chat.copyDiff')} />;
}

interface Props extends ReturnType<typeof useViewOptions> {
  text: string;
  model: Comparison;
  split: boolean;
  active: number;
  move: (step: number) => void;
  edit?: () => void;
  toggleContext?: () => void;
  canIgnore?: boolean;
  loading?: boolean;
}

export function DiffToolbar(props: Props) {
  const { text, model, split, view, change, move, active, edit, toggleContext } = props;
  const { added, removed, changes } = model;
  const count = changes.length;
  return <div className="git-diff-toolbar">
    <Tool icon="moveUp" label={t('client.gitStaging.previousHunk')} shortcut="Shift+F7"
      disabled={active <= 0} run={() => move(-1)} />
    <Tool icon="moveDown" label={t('client.gitStaging.nextHunk')} shortcut="F7"
      disabled={active + 1 >= count} run={() => move(1)} />
    {edit && <Tool icon="edit" label={t('client.gitStaging.jump')} shortcut="F4" run={edit} />}
    <i />
    <Choice labels={[t('client.chat.unified'), t('client.chat.sideBySide')]} icon={split ? 'diff' : 'unified'}
      selected={split} onChange={value => change({ split: value })} />
    {props.canIgnore && <Choice icon="spaces" selected={view.ignore} onChange={ignore => change({ ignore })}
      labels={[t('client.gitStaging.keepWhitespace'), t('client.gitStaging.ignoreWhitespace')]} />}
    <Choice icon="highlight" selected={view.words} onChange={words => change({ words })}
      labels={[t('client.gitStaging.highlightLines'), t('client.gitStaging.highlightWords')]} />
    <i />
    {toggleContext && <Tool icon={model.expanded ? 'collapse' : 'expand'} run={toggleContext}
      disabled={props.loading} label={t(model.expanded ? 'client.gitStaging.collapseUnchanged'
        : 'client.gitStaging.expandUnchanged')} />}
    {split && <Tool icon="syncScroll" label={t('client.gitStaging.syncScroll')} active={view.synced}
      run={() => change({ synced: !view.synced })} />}
    <Tool icon="wrap" label={t('client.projectBrowser.wrapLines')} active={view.wrap}
      run={() => change({ wrap: !view.wrap })} />
    <CopyDiff text={text} />
    <div className="git-diff-count" aria-live="polite">
      {!!count && <span className="git-diff-position">{active + 1} / {count}</span>}
      <span className="git-diff-total">{t('client.gitStaging.differenceCount', { count })}</span>
      <span className="git-diff-stats" aria-label={t('client.chat.linesAddedLinesRemoved', { added, removed })}>
        <b>+{added}</b><b>−{removed}</b>
      </span>
    </div>
  </div>;
}
