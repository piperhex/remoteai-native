import { Spin } from 'antd';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useDiffAutoLoad } from '../../chat/useDiffAutoLoad';
import { t } from '../../localization/browserClient';
import type { GitDiff } from '../../remote-chat/gitTypes';
import { GitIcon } from '../views/GitIcon';
import { DiffBridge } from './DiffBridge';
import { DiffLines, type LineSelection } from './DiffLines';
import { DiffToolbar, type useViewOptions } from './DiffToolbar';
import { editPosition, type EditPosition } from './editPosition';
import type { Comparison, Side } from './model';
import type { ContextReader } from './context';
import { captureFold } from './position';
import { useFolding, type ExpandSection } from './useFolding';
import './viewer.less';

interface Props extends ReturnType<typeof useViewOptions> {
  path: string;
  labels: [string, string];
  value: GitDiff;
  selection?: LineSelection;
  jump?: (line: number) => void;
  editCurrent?: (point: EditPosition, split: boolean) => void;
  readSource?: ContextReader;
  showShortFiles?: boolean;
  canIgnore?: boolean;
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
  return { active, move, edit, line };
}

interface ContentsProps extends Props {
  model: Comparison;
  split: boolean;
  active: number;
  startEditing?: () => void;
  expand?: ExpandSection;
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
  const restore = useRef<(() => void) | undefined>();
  const [section, setSection] = useState<{ id: number; start: number }>();
  const onExpand = expand && ((id: number, fully: boolean) => {
    const block = model.blocks.find(item => item.fold?.id === id);
    if (!block?.fold) return;
    const { fold, start } = block;
    expand(id, fully, () => {
      restore.current = captureFold(left.current, right.current, fold, view.synced);
      setSection({ id, start });
    });
  });
  // The last click removes the separator. Its replacement still has to be in the rendered page.
  const anchor = section && model.blocks.find(block => block.fold?.id === section.id);
  const target = Math.max(model.changes[active]?.start ?? 0, anchor?.start ?? section?.start ?? 0);
  const limit = Math.max(page.limit, target + 100);
  useLayoutEffect(() => {
    if (restore.current) {
      restore.current();
      restore.current = undefined;
      return;
    }
    reveal(left.current, active);
    reveal(right.current, active);
  }, [active, split, model, view.wrap]);
  const pane = (ref: RefObject<HTMLDivElement>, side: Side) => {
    const editable = side !== 'left' && !!props.editCurrent;
    return <div ref={ref} className="git-diff-pane git-tools-scroll" data-side={side} data-editable={editable}
      onClick={editable ? event => {
        const point = editPosition(event);
        if (point) props.editCurrent?.(point, split);
      } : undefined}
      onKeyDown={editable ? event => {
        if (event.key !== 'Enter' || event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
        event.preventDefault();
        props.startEditing?.();
      } : undefined}
      tabIndex={0} onScroll={page.onScroll} role="region"
      aria-label={side === 'left' ? props.labels[0] : side === 'right' ? props.labels[1] : path}>
      <DiffLines path={path} blocks={model.blocks} active={active} side={side} expand={onExpand}
        words={view.words} limit={limit} selection={selection} jump={props.jump} />
      {limit < model.total && (!split || (model.added > model.removed) === (side === 'right')) &&
        <span className="git-diff-end" ref={page.endRef} />}
    </div>;
  };
  return <div className="git-diff-content" data-wrap={view.wrap} data-split={split} data-picking={!!selection}
    role="group" aria-label={t('client.chat.codeDiffFor', { path })}
    aria-description={selection ? t('client.gitStaging.selectLines') : undefined}>
    {pane(left, split ? 'left' : 'unified')}
    {split && <>
      {pane(right, 'right')}
      <DiffBridge left={left} right={right} changes={model.changes} active={active}
        synced={view.synced} selection={selection} limit={limit} expand={onExpand} />
    </>}
  </div>;
}

export function DiffHeadings({ labels, split, startEditing, editing }: {
  labels: [string, string]; split: boolean; startEditing?: () => void; editing?: boolean;
}) {
  return <div className="git-diff-headings" data-split={split}>
    <span title={labels[0]}><GitIcon name="lock" />{labels[0]}</span>
    {!split && <GitIcon name="forward" />}
    <span title={labels[1]}>
      {startEditing ? <button type="button" onClick={startEditing}>
        <GitIcon name="edit" />{labels[1]}
      </button> : <><GitIcon name={editing ? 'edit' : 'lock'} />{labels[1]}</>}
    </span>
  </div>;
}

export function DiffViewer(props: Props) {
  const { labels, value, view } = props;
  const { model, toggle, expand, loading, warning } = useFolding(props);
  const { active, move, edit, line } = useNavigation(model, props.jump);
  const [wide, setWide] = useState(() => window.innerWidth >= 700);
  useEffect(() => {
    const resize = () => setWide(window.innerWidth >= 700);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const split = view.split ?? wide;
  const startEditing = props.editCurrent && (() => props.editCurrent?.({ line, column: 0 }, split));
  return <>
    <DiffToolbar {...props} text={value.text} model={model} split={split} active={active} move={move} edit={edit}
      toggleContext={toggle} loading={loading} />
    {value.truncated && <p className="git-diff-note">{t('client.git.thisDiffIsLargeOnlyPartOfItIsShown')}</p>}
    {warning && <p role="alert" className="git-diff-note">{warning}</p>}
    {loading && <Spin size="small" className="git-diff-context-loading" />}
    <DiffHeadings labels={labels} split={split} startEditing={startEditing} />
    {model.total ? <Contents {...props} model={model} split={split} active={active}
      expand={expand} startEditing={startEditing} /> :
      <pre className="git-diff-empty git-tools-scroll">
        {value.text || t('client.chat.noTextDiffIsAvailableForThisFile')}
      </pre>}
    {!!model.total && !!model.notes.length && <div className="git-diff-note">{model.notes[0]}</div>}
  </>;
}
