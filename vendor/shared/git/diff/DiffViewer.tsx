import { Spin } from 'antd';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useDiffAutoLoad } from '../../chat/useDiffAutoLoad';
import { displayError, t } from '../../localization/browserClient';
import type { GitDiff } from '../../remote-chat/gitTypes';
import { GitIcon } from '../views/GitIcon';
import { DiffBridge } from './DiffBridge';
import { DiffLines, type LineSelection } from './DiffLines';
import { DiffToolbar, type useViewOptions } from './DiffToolbar';
import { buildComparison, type Comparison, type Side } from './model';
import './viewer.less';

interface Props extends ReturnType<typeof useViewOptions> {
  path: string;
  labels: [string, string];
  value: GitDiff;
  selection?: LineSelection;
  jump?: (line: number) => void;
  readSource?: () => Promise<string>;
  canIgnore?: boolean;
}

function useComparison({ value, path, readSource }: Props) {
  const [source, setSource] = useState<string>();
  const [collapsed, collapse] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState('');
  const model = useMemo(() => buildComparison(path, value.text, collapsed ? undefined : source),
    [path, value.text, source, collapsed]);
  const canExpand = !!readSource && model.hasGaps && !value.truncated;
  const reader = useRef(readSource);
  reader.current = readSource;
  useEffect(() => {
    if (!canExpand || !reader.current || value.text.length > 16_384) return;
    let valid = true;
    // Show short files in full, without blocking the first paint on a second round trip.
    void reader.current().then(text => {
      if (!valid || text.length > 32_768 || text.split('\n', 151).length > 150) return;
      if (buildComparison(path, value.text, text).expanded) setSource(text);
    }).catch(() => { /* The patch remains usable if the host cannot supply more context. */ });
    return () => { valid = false; };
  }, [canExpand, path, value.text]);
  const toggle = async () => {
    if (loading || !readSource) return;
    setFailure('');
    if (model.expanded || collapsed) return collapse(!collapsed);
    try {
      setLoading(true);
      const text = await readSource();
      setSource(text);
    } catch (error) { setFailure(displayError(error)); }
    finally { setLoading(false); }
  };
  const warning = !collapsed && source !== undefined && !model.expanded ? t('client.gitStaging.stalePreview') : failure;
  return { model, loading, warning, toggle: canExpand ? toggle : undefined };
}

function useNavigation(model: Comparison, jump: Props['jump']) {
  const [index, setIndex] = useState(0);
  const active = Math.min(index, Math.max(0, model.changes.length - 1));
  const move = (step: number) => setIndex(Math.max(0, Math.min(active + step, model.changes.length - 1)));
  const target = model.changes[active];
  const line = target?.right[0]?.line.newLine ?? target?.left[0]?.line.oldLine ?? 1;
  const edit = jump && (() => jump(line));
  useEffect(() => {
    const navigate = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
      if (event.key === 'F4' && edit) edit();
      else if (event.key === 'F7') move(event.shiftKey ? -1 : 1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', navigate, true);
    return () => window.removeEventListener('keydown', navigate, true);
  });
  return { active, move, edit };
}

interface ContentsProps extends Props {
  model: Comparison;
  split: boolean;
  active: number;
  expand?: () => void;
}

function reveal(pane: HTMLDivElement | null, index: number) {
  if (!pane) return;
  const target = pane.querySelector<HTMLElement>('[data-change="' + index + '"]');
  if (!target) return;
  pane.scrollTop = target.offsetTop < pane.clientHeight * .65 ? 0 : target.offsetTop - pane.clientHeight * .35;
}

function Contents(props: ContentsProps) {
  const { model, split, active, view, path, expand, selection } = props;
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const page = useDiffAutoLoad(model.total);
  const limit = Math.max(page.limit, (model.changes[active]?.start ?? 0) + 100);
  useLayoutEffect(() => {
    reveal(left.current, active);
    reveal(right.current, active);
  }, [active, split, model, view.wrap]);
  const pane = (ref: RefObject<HTMLDivElement>, side: Side) =>
    <div ref={ref} className="git-diff-pane git-tools-scroll" data-side={side}
      tabIndex={0} onScroll={page.onScroll} role="region"
      aria-label={side === 'left' ? props.labels[0] : side === 'right' ? props.labels[1] : path}>
      <DiffLines path={path} blocks={model.blocks} active={active} side={side} expand={expand}
        words={view.words} limit={limit} selection={selection} jump={props.jump} />
      {limit < model.total && (!split || (model.added > model.removed) === (side === 'right')) &&
        <span className="git-diff-end" ref={page.endRef} />}
    </div>;
  return <div className="git-diff-content" data-wrap={view.wrap} data-split={split} data-picking={!!selection}
    role="group" aria-label={t('client.chat.codeDiffFor', { path })}
    aria-description={selection ? t('client.gitStaging.selectLines') : undefined}>
    {pane(left, split ? 'left' : 'unified')}
    {split && <>
      {pane(right, 'right')}
      <DiffBridge left={left} right={right} changes={model.changes} active={active}
        synced={view.synced} selection={selection} limit={limit} />
    </>}
  </div>;
}

export function DiffViewer(props: Props) {
  const { labels, value, view } = props;
  const { model, toggle, loading, warning } = useComparison(props);
  const { active, move, edit } = useNavigation(model, props.jump);
  const [wide, setWide] = useState(() => window.innerWidth >= 700);
  useEffect(() => {
    const resize = () => setWide(window.innerWidth >= 700);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const split = view.split ?? wide;
  return <>
    <DiffToolbar {...props} text={value.text} model={model} split={split} active={active} move={move} edit={edit}
      toggleContext={toggle} loading={loading} />
    {value.truncated && <p className="git-diff-note">{t('client.git.thisDiffIsLargeOnlyPartOfItIsShown')}</p>}
    {warning && <p role="alert" className="git-diff-note">{warning}</p>}
    {loading && <Spin size="small" />}
    <div className="git-diff-headings" data-split={split}>
      <span title={labels[0]}><GitIcon name="lock" />{labels[0]}</span>
      {!split && <GitIcon name="forward" />}
      <span title={labels[1]}>{labels[1]}</span>
    </div>
    {model.total ? <Contents {...props} model={model} split={split} active={active}
      expand={loading ? undefined : toggle} /> :
      <pre className="git-diff-empty git-tools-scroll">
        {value.text || t('client.chat.noTextDiffIsAvailableForThisFile')}
      </pre>}
    {!!model.total && !!model.notes.length && <div className="git-diff-note">{model.notes[0]}</div>}
  </>;
}
