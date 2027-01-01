import { useEffect, useRef, useState } from 'react';
import type { DiffLine } from '../../chat/diff';
import type { DiffBlame, DiffContextTarget, DiffSide, WorkspaceCall } from '../../remote-chat/gitExtras/workspace';
import { blameCommitAt } from '../../project-browser/blame';
import type { Side } from './model';

export type BlameReader = (side: DiffSide) => Promise<DiffBlame>;
export const loading = 'client.gitBlame.loading';
type Notice = typeof loading | 'client.gitBlame.unavailable' | 'client.gitBlame.changed'
  | 'client.gitExtras.unsupported';
type Results = Partial<Record<DiffSide, DiffBlame | Notice>>;
export interface BlameLine { side: DiffSide; number: number }

export function blameReader(workspace: WorkspaceCall | undefined, root: string, target: DiffContextTarget):
  BlameReader | undefined {
  if (!workspace) return;
  return async side => {
    const result = await workspace(root, { action: 'diffBlame', target, side });
    if (result.kind !== 'diffBlame') throw new Error('client.gitBlame.unavailable');
    return result;
  };
}

/** Unified deletions belong to the old file. Other rows follow the displayed postimage. */
export function blameLine(side: Side, line: DiffLine): BlameLine | undefined {
  if (side !== 'left' && line.newLine) return { side: 'right', number: line.newLine };
  if (line.oldLine) return { side: 'left', number: line.oldLine };
}

function lookup(results: Results, line: BlameLine) {
  const data = results[line.side];
  if (!data || typeof data === 'string') return data ?? loading;
  return blameCommitAt(data, line.number);
}

function notice(reason: unknown): Notice {
  const error = reason instanceof Error ? reason.message : String(reason);
  if (error.includes('client.gitExtras.unsupported') || /unknown variant .diffBlame./i.test(error)) {
    return 'client.gitExtras.unsupported';
  }
  return error.includes('client.gitBlame.changed') ? 'client.gitBlame.changed' : 'client.gitBlame.unavailable';
}

export type PaneBlame = {
  enabled: boolean;
  toggle: () => void;
  inspect: (side: DiffSide) => void;
  lookup: (line: BlameLine) => ReturnType<typeof lookup>;
  now: number;
};

/** A viewer owns a single immutable diff. Fetch each side only when requested and retain it across folds. */
export function useDiffBlame(read: BlameReader | undefined, split: boolean) {
  const [selected, select] = useState({ left: false, right: false });
  const [results, update] = useState<Results>({});
  const requested = useRef(new Set<DiffSide>());
  const [now] = useState(() => Date.now() / 1000);
  const inspect = (side: DiffSide) => {
    if (!read || requested.current.has(side)) return;
    requested.current.add(side);
    update(previous => ({ ...previous, [side]: loading }));
    void read(side).then(data => update(previous => ({ ...previous, [side]: data })))
      .catch(reason => {
        requested.current.delete(side);
        update(previous => ({ ...previous, [side]: notice(reason) }));
      });
  };
  const unified = selected.left || selected.right;
  useEffect(() => {
    if (split ? selected.left : unified) inspect('left');
    if (split ? selected.right : unified) inspect('right');
  }, [split, selected]);
  return (side: Side): PaneBlame | undefined => {
    if (!read) return;
    const enabled = side === 'unified' ? unified : selected[side];
    const toggle = () => select(side === 'unified' ? { left: !enabled, right: !enabled }
      : { ...selected, [side]: !enabled });
    return { enabled, toggle, inspect, lookup: line => lookup(results, line), now };
  };
}
