import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { Animated, ViewToken } from 'react-native';
import { useCommittedCallback } from '../../vendor/shared/chat/useCommittedCallback';
import type { LocatedMailSummary } from '../../vendor/shared/mailbox/client';

const MAX_SCOPES = 24;
const MAX_RETRIES = 3;
const MEASURE_DELAY_MS = 100;
type Anchor = Pick<LocatedMailSummary, 'key' | 'source'> & { tail?: string };
type Target = Anchor & { viewPosition: number; attempts: number };
export type MailPositions = Map<string, Anchor>;
interface PositionOptions { readerKey?: string; positions?: MailPositions; scope?: string }

function locate(rows: LocatedMailSummary[], anchor?: Anchor) {
  return anchor ? rows.findIndex(row => row.key === anchor.key && row.source === anchor.source) : -1;
}

/** Keep the previous first visible message, or the bottom edge when the same last row is still present. */
export function useMailPosition(rows: LocatedMailSummary[], active: boolean,
  { readerKey, positions, scope }: PositionOptions) {
  const list = useRef<Animated.FlatList<LocatedMailSummary>>(null);
  const [initial] = useState(() => {
    const anchor = scope ? positions?.get(scope) : undefined;
    const index = locate(rows, anchor);
    return index > 0 && anchor ? { index, ...anchor, viewPosition: 0, attempts: 0 } : undefined;
  });
  const target = useRef<Target | undefined>(initial);
  const settlingEnd = useRef(initial?.tail);
  const opened = useRef<Anchor | undefined>(undefined);
  const visible = useRef<string[]>([]);
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clearTarget = useCallback(() => {
    clearTimeout(retry.current);
    retry.current = undefined;
    target.current = undefined;
  }, []);
  const cancel = useCallback(() => {
    settlingEnd.current = undefined;
    clearTarget();
  }, [clearTarget]);
  // FlatList can report the last row before its leading spacer has a height. Follow the measured
  // content edge while it settles, even if the first viewability event already matched the goal.
  const alignEnd = useCommittedCallback((viewport: number, content: number, offset: number = 0) => {
    if (!active || !settlingEnd.current || !viewport) return;
    if (rows.at(-1)?.key !== settlingEnd.current) { settlingEnd.current = undefined; return; }
    if (content - viewport - offset > 1) {
      list.current?.scrollToOffset({ offset: content - viewport, animated: false });
    }
  });
  const reveal = useCommittedCallback(() => {
    retry.current = undefined;
    const goal = target.current;
    if (!goal || !active || !list.current) return;
    const index = locate(rows, goal);
    if (index < 0 || goal.attempts >= MAX_RETRIES) { cancel(); return; }
    target.current = { ...goal, attempts: goal.attempts + 1 };
    if (goal.tail && rows.at(-1)?.key === goal.tail) list.current.scrollToEnd({ animated: false });
    else list.current.scrollToIndex({ index, viewPosition: goal.viewPosition, animated: false });
  });
  const failed = useCommittedCallback(({ index, averageItemLength }: { index: number; averageItemLength: number }) => {
    if (!target.current || !active) return;
    // A variable-height row outside FlatList's measured window needs an approximate jump first.
    if (averageItemLength > 0) list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
    if (retry.current === undefined) retry.current = setTimeout(reveal, MEASURE_DELAY_MS);
  });
  const observe = useCommittedCallback((items: ViewToken<LocatedMailSummary>[]) => {
    visible.current = items.map(token => token.key ?? rows[token.index ?? -1]?.key);
    if (!active) return false;
    if (target.current) {
      const { tail, key } = target.current;
      const restoreEnd = !!tail && tail === rows.at(-1)?.key;
      if (!visible.current.includes(restoreEnd ? tail : key)) {
        if (items.length && retry.current === undefined) retry.current = setTimeout(reveal, MEASURE_DELAY_MS);
        return false;
      }
      clearTarget();
      if (restoreEnd) list.current?.scrollToEnd({ animated: false });
    }
    if (settlingEnd.current && settlingEnd.current === rows.at(-1)?.key &&
      !visible.current.includes(settlingEnd.current)) return false;
    const first = items[0]?.index;
    if (scope && positions && first != null && rows[first]) {
      positions.delete(scope);
      const { key, source } = items[0].item ?? rows[first];
      const tail = items.at(-1)?.index === rows.length - 1 ? rows.at(-1)?.key : undefined;
      if (first > 0) positions.set(scope, { key, source, tail });
      if (positions.size > MAX_SCOPES) positions.delete(positions.keys().next().value!);
    }
    return true;
  });
  useLayoutEffect(() => {
    if (readerKey && readerKey !== opened.current?.key) {
      const item = rows.find(row => row.key === readerKey);
      if (item) opened.current = { key: item.key, source: item.source };
    }
    if (!active || !opened.current) return;
    const item = opened.current;
    opened.current = undefined;
    if (visible.current.includes(item.key)) return;
    target.current = { ...item, viewPosition: 0.5, attempts: 0 };
    reveal();
  }, [active, readerKey, rows, reveal]);
  useLayoutEffect(() => {
    if (!active || (!target.current && !settlingEnd.current)) return cancel;
    // A first layout without measured items can leave initialScrollIndex at zero with no scroll event.
    if (target.current?.attempts === 0 && retry.current === undefined) {
      retry.current = setTimeout(reveal, MEASURE_DELAY_MS);
    }
    // A native scroll clamped at an edge may not produce another viewability callback.
    const timeout = setTimeout(cancel, (MAX_RETRIES + 2) * MEASURE_DELAY_MS);
    return () => { clearTimeout(timeout); cancel(); };
  }, [active, cancel, reveal]);
  return { list, initialScrollIndex: initial?.index, target, observe, failed, cancel, alignEnd };
}
