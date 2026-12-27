import { presentableDiff } from '@codemirror/merge';
import { Button, Checkbox } from 'antd';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { pairDiffLines, type DiffLine, type DiffPair } from '../../chat/diff';
import { parseFileChange } from '../../chat/diffParser';
import { useDiffAutoLoad } from '../../chat/useDiffAutoLoad';
import { fileLanguage, HighlightedCode } from '../../conversation/CodeHighlight';
import { t } from '../../localization/browserClient';

interface Row {
  kind: 'hunk' | 'line';
  left?: DiffLine;
  right?: DiffLine;
  heading?: DiffLine;
  paired?: DiffLine;
  hunk?: number;
  changes: number[];
}

function rowsFor(lines: readonly DiffLine[], split: boolean) {
  const positions = new Map(lines.map((line, index) => [line, index]));
  const hunks: number[] = [];
  const rows: Row[] = [];
  const grouped = pairDiffLines(lines);
  const peers = new Map<DiffLine, DiffLine>();
  for (const pair of grouped) {
    if (pair.left?.kind === 'remove' && pair.right?.kind === 'add') {
      peers.set(pair.left, pair.right); peers.set(pair.right, pair.left);
    }
  }
  for (const pair of split ? grouped : lines.map<DiffPair>(line =>
    line.kind === 'hunk' || line.kind === 'meta' ? { heading: line } : { left: line })) {
    const { heading, left, right } = pair;
    if (heading?.kind === 'meta') continue;
    if (heading) {
      hunks.push(rows.length);
      rows.push({ kind: 'hunk', heading, hunk: hunks.length, changes: [] });
      continue;
    }
    const changes = [left, right].filter((line): line is DiffLine =>
      line?.kind === 'add' || line?.kind === 'remove').map(line => positions.get(line)!);
    if (hunks.length) rows[hunks[hunks.length - 1]].changes.push(...changes);
    rows.push({ kind: 'line', left, right, changes, paired: left ? peers.get(left) : undefined });
  }
  return { rows, positions, hunks };
}

function highlighted(line: DiffLine, peer: DiffLine | undefined, language: string) {
  if (!peer || line.kind === 'context' || line.text.length + peer.text.length > 4_000) {
    return <HighlightedCode text={line.text || ' '} language={language} />;
  }
  const nodes: ReactNode[] = [];
  let index = 0;
  for (const change of presentableDiff(line.text, peer.text, { scanLimit: 300, timeout: 10 })) {
    nodes.push(line.text.slice(index, change.fromA));
    if (change.toA > change.fromA) {
      nodes.push(<mark key={change.fromA}>{line.text.slice(change.fromA, change.toA)}</mark>);
    }
    index = change.toA;
  }
  return <code>{nodes}{line.text.slice(index)}</code>;
}

interface Props {
  path: string;
  text: string;
  split: boolean;
  words: boolean;
  picked: Set<number>;
  toggle?: (offsets: number[]) => void;
  jump?: (line: number) => void;
}

function PatchCell({ line, peer, props, offset }: {
  line: DiffLine; peer?: DiffLine; props: Props; offset: number;
}) {
  const value = line.newLine ?? line.oldLine ?? 1;
  const changed = line.kind === 'remove' || line.kind === 'add';
  return <div data-kind={line.kind} className="git-stage-cell">
    {props.toggle && changed ? <Checkbox checked={props.picked.has(offset)}
      aria-label={t(line.kind === 'add' ? 'client.gitStaging.lineAdded'
        : 'client.gitStaging.lineRemoved', { n: value })}
      onChange={() => props.toggle?.([offset])} /> : <span />}
    {line.newLine && props.jump ? <button type="button"
      aria-label={t('client.gitStaging.jumpLine', { n: line.newLine })} onClick={() => props.jump?.(value)}>
      {value}</button> : <span>{value}</span>}
    <span aria-hidden>{line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ''}</span>
    {highlighted(line, props.words ? peer : undefined, fileLanguage(props.path))}
  </div>;
}

function HunkHeading({ row, props }: { row: Row; props: Props }) {
  const checked = row.changes.filter(offset => props.picked.has(offset)).length;
  return <div className="git-stage-hunk" data-hunk={row.hunk}>
    {props.toggle && <Checkbox aria-label={t('client.gitStaging.selectHunk', { n: row.hunk ?? 1 })}
      checked={checked > 0 && checked === row.changes.length}
      indeterminate={checked > 0 && checked < row.changes.length} onChange={() => props.toggle?.(row.changes)} />}
    <code>{row.heading?.text}</code>
  </div>;
}

export function PatchView(props: Props) {
  const { path, text, split } = props;
  const { rows, positions, hunks } = useMemo(() => {
    const file = parseFileChange({ path, diff: text, kind: { type: 'update' } }, true);
    return rowsFor(file.lines, split);
  }, [path, text, split]);
  const [active, setActive] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const { limit, loadMore, endRef, onScroll } = useDiffAutoLoad(rows.length);
  const end = Math.max(limit, (hunks[active] ?? 0) + 100);
  const move = (step: number) => setActive(value => (value + step + hunks.length) % hunks.length);
  useEffect(() => {
    const node = scroll.current?.querySelector<HTMLElement>('[data-hunk="' + (active + 1) + '"]');
    if (node && scroll.current) scroll.current.scrollTop = node.offsetTop;
  }, [active, text]);
  if (!rows.length) return <pre className="git-tools-code">{text || t('client.git.noTextDiffToDisplay')}</pre>;
  return <>
    {hunks.length > 1 && <div className="git-tools-row git-stage-navigation">
      <Button type="text" size="small" aria-label={t('client.gitStaging.previousHunk')}
        icon={<ChevronUp size={16} />} onClick={() => move(-1)} />
      <span>{active + 1} / {hunks.length}</span>
      <Button type="text" size="small" aria-label={t('client.gitStaging.nextHunk')}
        icon={<ChevronDown size={16} />} onClick={() => move(1)} />
    </div>}
    <div className="git-stage-patch git-tools-scroll" ref={scroll} tabIndex={0}
      role="group" aria-label={t('client.chat.codeDiffFor', { path })}
      aria-description={props.toggle ? t('client.gitStaging.selectLines') : undefined} onScroll={onScroll}>
      {rows.slice(0, end).map((row, n) => row.kind === 'hunk' ? <HunkHeading key={n} row={row} props={props} />
        : <div key={n} className={split ? 'git-stage-pair' : 'git-stage-row'}>
          {row.left ? <PatchCell line={row.left} peer={row.paired} props={props}
            offset={positions.get(row.left)!} /> : <span />}
          {split && (row.right ? <PatchCell line={row.right} peer={row.left} props={props}
            offset={positions.get(row.right)!} /> : <span />)}
        </div>)}
      {end < rows.length && <span ref={endRef}><Button type="link" onClick={loadMore}>
        {t('client.chat.showMoreLinesRemaining', { count: rows.length - end })}</Button></span>}
    </div>
  </>;
}
