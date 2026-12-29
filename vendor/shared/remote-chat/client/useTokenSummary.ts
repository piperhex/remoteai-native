import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getGuiToolWatch } from '../toolUpdates';
import { decodeTokenSummary, QUOTA_HISTORY_FORMAT, type TokenSummaryResponse } from '../tokenSummaryCodec';
import { TOKEN_SUMMARY_OPERATION, MAX_SUMMARY_WEEKS, MIN_SUMMARY_WEEKS, type ReadTokenSummary, type TokenSummary } from '../tokenSummary';
import { createDashboardLoader } from '../../token-usage/dashboardLoader';
import { browserTokenSummaryStorage, TokenSummaryCache, type TokenSummaryStorage } from './tokenSummaryCache';

const DEFAULT_SUMMARY_WEEKS = 2;

interface Options {
  read: ReadTokenSummary;
  active: boolean;
  scope: string;
  storage?: TokenSummaryStorage;
}

function emptySnapshot(cache: TokenSummaryCache) {
  return { cache, weeks: DEFAULT_SUMMARY_WEEKS, data: null as TokenSummary | null,
    hydrated: false, loading: false, error: '' };
}

export function useTokenSummary({ read, active, scope, storage = browserTokenSummaryStorage }: Options) {
  const cache = useMemo(() => new TokenSummaryCache(storage, scope), [storage, scope]);
  const [snapshot, setSnapshot] = useState(() => emptySnapshot(cache));
  // Never render another account or computer's data during a scope change.
  const current = snapshot.cache === cache ? snapshot : emptySnapshot(cache);
  const { weeks, data, hydrated, loading, error } = current;
  const scheduler = useRef(createDashboardLoader());
  const reload = useRef(() => undefined as void);

  useEffect(() => {
    let mounted = true;
    void cache.load().then(saved => {
      if (!mounted) return;
      setSnapshot(previous => previous.cache === cache && previous.hydrated ? previous : {
        ...emptySnapshot(cache), data: saved, weeks: saved?.weeks ?? DEFAULT_SUMMARY_WEEKS, hydrated: true,
      });
    });
    return () => { mounted = false; };
  }, [cache]);

  useEffect(() => {
    if (!active || !hydrated) {
      reload.current = () => undefined;
      setSnapshot(previous => previous.loading ? { ...previous, loading: false } : previous);
      return;
    }
    let mounted = true;
    let revision = 0;
    const accept = (next: TokenSummary) => {
      if (!mounted) return;
      revision++;
      setSnapshot(previous => ({ ...previous, data: next, loading: false, error: '' }));
      void cache.save(next);
    };
    const failed = () => {
      if (mounted) setSnapshot(previous => ({ ...previous, loading: false,
        error: '暂时无法加载，请确认电脑已连接且已更新至最新版本，再重试。' }));
    };
    const task = async () => {
      if (!mounted) return;
      const token = revision;
      setSnapshot(previous => ({ ...previous, loading: true, error: '' }));
      try {
        const next = await read(weeks);
        if (token === revision) accept(next);
      } catch { if (token === revision) failed(); }
    };
    reload.current = () => { void scheduler.current(task); };
    const subscribe = getGuiToolWatch(read);
    const initial = () => { if (mounted) void scheduler.current(task, true); };
    if (subscribe) setSnapshot(previous => ({ ...previous, loading: true, error: '' }));
    const stop = subscribe?.<TokenSummaryResponse>({ operation: TOKEN_SUMMARY_OPERATION, weeks,
      quotaHistoryFormat: QUOTA_HISTORY_FORMAT }, value => {
      try { accept(decodeTokenSummary(value)); } catch { failed(); }
    }, initial);
    if (!subscribe) initial();
    return () => { mounted = false; stop?.(); };
  }, [active, read, weeks, cache, hydrated]);

  const changeWeeks = useCallback((value: number) => {
    if (!Number.isInteger(value) || value < MIN_SUMMARY_WEEKS || value > MAX_SUMMARY_WEEKS) return;
    setSnapshot(previous => ({ ...(previous.cache === cache ? previous : emptySnapshot(cache)),
      weeks: value, hydrated: true }));
  }, [cache]);
  const refresh = useCallback(() => reload.current(), []);
  return { data, weeks, loading, error, changeWeeks, refresh };
}
