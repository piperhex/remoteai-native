import { Tooltip, theme } from 'antd';
import { useEffect, useState } from 'react';
import { t } from '../../localization/browserClient';
import { GRAPH_ROW_HEIGHT, hasHead, type GraphArrow, type GraphRow } from '../../remote-chat/gitGraph';
import type { GitCommit } from '../../remote-chat/gitTypes';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { HistoryNavigation } from './useHistoryNavigation';

const relative = (x: number, width: number) => `${x / width * 100}%`;
export function Graph({ row }: { row: GraphRow }) {
  const cx = relative(row.x, row.width);
  const head = hasHead(row.commit);
  return <svg className="git-history-graph" aria-hidden="true">
    {row.lines.map(({ x1, x2, y1, y2, color }, index) =>
      <line key={index} x1={relative(x1, row.width)} x2={relative(x2, row.width)}
        y1={relative(y1, GRAPH_ROW_HEIGHT)} y2={relative(y2, GRAPH_ROW_HEIGHT)}
        stroke={color} strokeLinecap="round" />)}
    {head && <circle cx={cx} cy="50%" r="5.6" stroke={row.color} fill="var(--git-surface)" strokeWidth="1.4" />}
    <circle cx={cx} cy="50%" r={head ? 3.2 : 3.9} fill={row.color} />
  </svg>;
}

interface Props {
  row: GraphRow;
  panel: RemoteGit;
  navigation: HistoryNavigation;
  dateFormat: Intl.DateTimeFormat;
  commitTimestamp: boolean;
}

function Preview({ commit, label, dateFormat, commitTimestamp }: Pick<Props, 'dateFormat' | 'commitTimestamp'> & {
  commit?: GitCommit; label: string;
}) {
  if (!commit) return <>{label}</>;
  const date = new Date(commitTimestamp && commit.commitDate || commit.date);
  return <span className="gt-edge-preview">
    <span>{label}</span>
    <strong>{commit.subject}</strong>
    <span>{commit.author} · {Number.isNaN(date.getTime()) ? commit.date : dateFormat.format(date)}</span>
  </span>;
}

function placement(up: boolean) {
  if (typeof window !== 'undefined' && window.innerWidth < 540) return up ? 'top' : 'bottom';
  return up ? 'rightBottom' : 'rightTop';
}

function EdgeLink({ row, panel, navigation, arrow, dateFormat, commitTimestamp }: Props & { arrow: GraphArrow }) {
  const { token } = theme.useToken();
  const { target, x, color, up } = arrow;
  const { historyRepository, client: { timeline } } = panel;
  const [open, setOpen] = useState(false);
  const [resolved, setResolved] = useState<GitCommit>();
  const commit = navigation.find(target) ?? resolved;
  const label = t('client.gitTimeline.goToCommit', { hash: target.slice(0, 8) });
  useEffect(() => {
    if (!open || commit || !timeline) return;
    let active = true;
    void timeline(historyRepository, { action: 'resolve', target }).then(reply => {
      if (active && reply.kind === 'resolved' && reply.commit.hash === target) setResolved(reply.commit);
    }).catch(() => { /* The hash still identifies the target when an optional preview is unavailable. */ });
    return () => { active = false; };
  }, [open, commit, timeline, historyRepository, target]);
  return <Tooltip open={open} onOpenChange={setOpen} trigger={['hover', 'focus']}
    placement={placement(up)}
    color={token.colorBgElevated} styles={{ root: {
      maxWidth: 'min(400px, calc(100vw - 24px))', pointerEvents: 'none',
    },
      body: { color: token.colorText, border: '1px solid ' + token.colorBorderSecondary } }}
    title={<Preview commit={commit} label={label} dateFormat={dateFormat} commitTimestamp={commitTimestamp} />}>
    <button type="button" style={{ left: relative(x, row.width), color }} data-up={up} disabled={!navigation.enabled}
      onClick={() => { setOpen(false); navigation.jump(target); }} aria-label={label}>
      <svg aria-hidden viewBox="0 0 12 9">
        <path d="M2 1 6 8l4-7" stroke="currentColor" strokeWidth="1.2" fill="none" />
      </svg>
    </button>
  </Tooltip>;
}

export function EdgeLinks(props: Props) {
  if (!props.row.arrows.length) return null;
  return <span className="gt-edge-links">
    {props.row.arrows.map(arrow => <EdgeLink key={arrow.x + ':' + arrow.target} {...props} arrow={arrow} />)}
  </span>;
}
