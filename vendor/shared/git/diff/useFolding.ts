import { useEffect, useMemo, useRef, useState } from 'react';
import { displayError } from '../../localization/browserClient';
import type { DiffContext } from '../../remote-chat/gitExtras/workspace';
import type { GitDiff } from '../../remote-chat/gitTypes';
import type { ContextReader } from './context';
import { openFold, type Openings } from './folding';
import { buildComparison } from './model';

export type ExpandSection = (id: number, fully: boolean, anchor: () => void) => void;

interface Props {
  value: GitDiff;
  path: string;
  readSource?: ContextReader;
  showShortFiles?: boolean;
}

function verify(path: string, patch: string, context: DiffContext) {
  if (context.text === undefined) throw new Error('client.gitStaging.sourceUnavailable');
  if (!buildComparison(path, patch, context, new Map()).verified) {
    throw new Error('client.gitStaging.stalePreview');
  }
}

export function useFolding({ value, path, readSource, showShortFiles }: Props) {
  const [source, setSource] = useState<DiffContext>();
  const [open, setOpen] = useState<Openings>(() => new Map());
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const cache = useRef<Promise<DiffContext>>();
  const reader = useRef(readSource);
  reader.current = readSource;
  const model = useMemo(() => buildComparison(path, value.text, source, open), [path, value.text, source, open]);
  const canExpand = !!readSource && !value.truncated && model.hasGaps;
  const active = useRef(false);
  const pending = useRef(false);

  // The first paint uses just the patch. Share a pending preview with a quick first click.
  useEffect(() => {
    active.current = true;
    if (canExpand && reader.current) {
      const request = cache.current ??= reader.current(true);
      void request.then(next => {
        if (!active.current || pending.current || request !== cache.current) return;
        if (next.text !== undefined) verify(path, value.text, next);
        setSource(next);
        if (showShortFiles && next.text !== undefined && next.text.length <= 32768 && next.lines <= 150) {
          setOpen('all');
        }
      }).catch(() => {
        if (cache.current === request) cache.current = undefined;
      });
    }
    return () => { active.current = false; };
  }, [canExpand, showShortFiles, path, value.text]);

  const show = async (id?: number, fully = false, anchor?: () => void) => {
    if (pending.current || !readSource) return;
    setFailure(undefined);
    if (id === undefined && model.expanded) {
      setOpen(new Map());
      return;
    }
    try {
      pending.current = true;
      let next = source;
      if (next?.text === undefined) {
        setLoading(true);
        next ??= await cache.current;
        if (!active.current) return;
        if (next?.text === undefined) next = await readSource(false);
        if (!active.current) return;
      }
      if (!model.verified) verify(path, value.text, next);
      anchor?.();
      setSource(next);
      setOpen(current => id === undefined ? 'all' : openFold(current, id, fully));
    } catch (error) {
      if (active.current) setFailure(error);
    } finally {
      pending.current = false;
      if (active.current) setLoading(false);
    }
  };
  const expand: ExpandSection = (id, fully, anchor) => void show(id, fully, anchor);
  const warning = failure ? displayError(failure) : '';
  return { model, loading, warning, toggle: canExpand ? () => void show() : undefined,
    expand: canExpand ? expand : undefined };
}
