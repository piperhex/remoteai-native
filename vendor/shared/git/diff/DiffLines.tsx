import { Checkbox } from 'antd';
import { memo, useMemo } from 'react';
import { fileLanguage, HighlightedCode } from '../../conversation/CodeHighlight';
import { t } from '../../localization/browserClient';
import { GitIcon } from '../views/GitIcon';
import { foldRange } from './folding';
import { wordRanges, type Block, type CodeLine, type Side } from './model';

export interface LineSelection {
  picked: ReadonlySet<number>;
  toggle: (offsets: number[]) => void;
}

interface Props {
  path: string;
  side: Side;
  selection?: LineSelection;
  words: boolean;
  jump?: (line: number) => void;
}

export function ChangeCheck({ block, selection }: { block: Block; selection: LineSelection }) {
  const offsets = block.unified.map(entry => entry.offset);
  const checked = offsets.filter(offset => selection.picked.has(offset)).length;
  const label = t('client.gitStaging.selectHunk', { n: (block.change ?? 0) + 1 });
  return <Checkbox checked={!!checked && checked === offsets.length} aria-label={label} title={label}
    indeterminate={!!checked && checked < offsets.length} onChange={() => selection.toggle(offsets)} />;
}

const SourceText = memo(function SourceText({ entry, words, language }: {
  entry: CodeLine; words: boolean; language: string;
}) {
  const ranges = useMemo(() => {
    const { peer, line } = entry;
    if (words && peer) return wordRanges(line.text, peer.text);
  }, [entry, words]);
  return <HighlightedCode language={language} text={entry.line.text || ' '} ranges={ranges} />;
});

function LineNumber({ value, jump }: { value?: number; jump?: (line: number) => void }) {
  if (!value || !jump) return <span className="git-diff-number">{value}</span>;
  const label = t('client.gitStaging.jumpLine', { n: value });
  return <button type="button" className="git-diff-number" aria-label={label} title={label}
    onClick={() => jump(value)}>{value}</button>;
}

function LineCheck({ entry, selection, side }: { entry: CodeLine; selection: LineSelection; side: Side }) {
  const { line, offset } = entry;
  const add = line.kind === 'add';
  const checked = selection.picked.has(offset);
  const label = t(add ? 'client.gitStaging.lineAdded' : 'client.gitStaging.lineRemoved',
    { n: line.newLine ?? line.oldLine ?? 1 });
  if (side === 'unified') return <Checkbox checked={checked} title={label} aria-label={label}
    onChange={() => selection.toggle([offset])} />;
  return <button type="button" role="checkbox" className="git-diff-line-check" aria-label={label}
    title={label} aria-checked={checked} onClick={() => selection.toggle([offset])}>
    <GitIcon name={checked ? 'accept' : add ? 'takeLeft' : 'takeRight'} />
  </button>;
}

function Gutter({ entry, side, selection, jump, block }: Props & { entry: CodeLine; block: Block }) {
  const { line } = entry;
  const add = line.kind === 'add';
  const changed = add || line.kind === 'remove';
  const unified = side === 'unified';
  return <span className="git-diff-gutter">
    {unified && selection && <span className="git-diff-select">
      {changed && entry === block.unified[0] && <ChangeCheck block={block} selection={selection} />}
    </span>}
    {selection && <span className="git-diff-select">
      {changed && <LineCheck entry={entry} side={side} selection={selection} />}
    </span>}
    {side !== 'right' && <LineNumber value={line.oldLine} />}
    {side !== 'left' && <LineNumber value={line.newLine} jump={jump} />}
    {unified && <span aria-hidden="true">{changed ? add ? '+' : '−' : ' '}</span>}
  </span>;
}

function CodeBlock({ block, count, active, ...props }: Props & { block: Block; count: number; active: number }) {
  const { side, words, path } = props;
  const language = fileLanguage(path);
  const lines = block[side];
  return <div data-change={block.change} data-tone={block.tone} className="git-diff-block"
    data-current={active === block.change}>
    {lines.slice(0, count).map((entry, index) =>
      <div key={index} className="git-diff-line" data-kind={entry.line.kind}
        data-unpaired={block.tone === 'modified' && !entry.peer || undefined}
        data-line={side === 'left' ? entry.line.oldLine : entry.line.newLine}>
        <Gutter {...props} entry={entry} block={block} />
        <SourceText entry={entry} language={language} words={words} />
      </div>)}
  </div>;
}

export function DiffLines({ blocks, active, limit, expand, ...props }: Props & {
  blocks: Block[]; active: number; limit: number; expand?: (id: number, fully: boolean) => void;
}) {
  const label = t('client.gitStaging.expandUnchanged');
  return <div className="git-diff-source">
    {blocks.map(block => {
      if (block.start >= limit) return null;
      const { fold } = block;
      if (!fold) return <CodeBlock key={block.start} {...props} block={block}
        active={active} count={limit - block.start} />;
      const range = foldRange(fold, props.side === 'left');
      const title = label + ' (' + range + ')';
      return <div className="git-diff-gap" key={'fold-' + fold.id} data-fold={fold.id} data-range={range}>
        {expand ? <button type="button" title={title} aria-label={title}
          onClick={event => expand(fold.id, event.shiftKey || event.ctrlKey || event.metaKey)} />
          : <span title={range} aria-label={range} />}
      </div>;
    })}
  </div>;
}
