import { Spin } from 'antd';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../localization/browserClient';
import type { GitDiff } from '../../remote-chat/gitTypes';
import { GitIcon } from '../views/GitIcon';
import { DiffBridge } from './DiffBridge';
import { DiffLines, type LineSelection } from './DiffLines';
import { DiffToolbar, type useViewOptions } from './DiffToolbar';
import { editPosition, type EditPosition } from './editPosition';
import { editLine, type Block, type Comparison } from './model';
import type { ContextReader } from './context';
import { captureFold } from './position';
import { useDiffBlame, type BlameReader } from './useDiffBlame';
import { useDiffPane, type DiffPane } from './useDiffPane';
import { useFolding, type ExpandSection } from './useFolding';
import './viewer.less';

const NO_BLOCKS: Block[] = [];

interface Props extends ReturnType<typeof useViewOptions> {
  path: string;
  labels: [string, string];
  value: GitDiff;
  selection?: LineSelection;
  jump?: (line: number) => void;
  editCurrent?: (point: EditPosition, split: boolean) => void;
  readSource?: ContextReader;
  readBlame?: BlameReader;
  showShortFiles?: boolean;
  canIgnore?: boolean;
}

function useNavigation(model: Comparison, jump: Props['jump']) {
  const [index, setIndex] = useState(0);
  const active = Math.min(index, Math.max(0, model.changes.length - 1));
  const move = (step: number) => setIndex(Math.max(0, Math.min(active + step, model.changes.length - 1)));
  const line = editLine(model.changes[active]);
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

function Contents(props: ContentsProps) {
  const { model, split, active, view, path, expand, selection } = props;
  const blame = useDiffBlame(props.readBlame, split);
  const first = split ? 'left' : 'unified';
  const left = useDiffPane(model.blocks, first, view.wrap, blame(first)?.enabled);
  const right = useDiffPane(split ? model.blocks : NO_BLOCKS, 'right', view.wrap, blame('right')?.enabled);
  const restore = useRef<ReturnType<typeof captureFold>>();
  const onExpand = expand && ((id: number, fully: boolean) => {
    const fold = left.layout.folds.get(id)?.block.fold;
    if (!fold) return;
    expand(id, fully, () => {
      restore.current = captureFold(left, right, fold, view.synced);
    });
  });
  useLayoutEffect(() => {
    if (restore.current) {
      restore.current(left, right);
      restore.current = undefined;
      return;
    }
    left.reveal(active);
    right.reveal(active);
  }, [active, split, model, view.wrap]);
  const pane = ({ element, layout, viewport, paint }: DiffPane) => {
    const { side } = layout;
    const editable = side !== 'left' && !!props.editCurrent;
    return <div ref={element} className="git-diff-pane git-tools-scroll" data-side={side} data-editable={editable}
      onClick={editable ? event => {
        const point = editPosition(event);
        if (point) props.editCurrent?.(point, split);
      } : undefined}
      onKeyDown={editable ? event => {
        if (event.key !== 'Enter' || event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
        event.preventDefault();
        props.startEditing?.();
      } : undefined}
      tabIndex={0} onScroll={() => paint()} role="region"
      aria-label={side === 'left' ? props.labels[0] : side === 'right' ? props.labels[1] : path}>
      <DiffLines path={path} layout={layout} viewport={viewport} active={active} side={side} expand={onExpand}
        words={view.words} selection={selection} jump={props.jump} blame={blame(side)} />
    </div>;
  };
  return <div className="git-diff-content" data-wrap={view.wrap} data-split={split} data-picking={!!selection}
    role="group" aria-label={t('client.chat.codeDiffFor', { path })}
    aria-description={selection ? t('client.gitStaging.selectLines') : undefined}>
    {pane(left)}
    {split && <>
      {pane(right)}
      <DiffBridge left={left} right={right} changes={model.changes} active={active}
        synced={view.synced} selection={selection} expand={onExpand} />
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
