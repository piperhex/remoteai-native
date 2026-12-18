import { useEffect, useRef, useState } from 'react';
import { USAGE_REFRESH_INTERVAL_MS, type ConcurrentUsage, type ReadUsage, type UsageSummary } from '../usage';
import { decodeUsageSummary } from '../usageSummary';
import { defaultText } from '../../localization/messages';

interface PendingRead { threadId?: string; queued?: () => void }

interface Snapshot {
  read: ReadUsage; threadId?: string; usage: UsageSummary | null; error: string;
  concurrent?: ConcurrentUsage;
}

export function useChatUsage(read: ReadUsage | undefined, active: boolean, threadId?: string) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const pending = useRef(new Map<ReadUsage, PendingRead>());
  const refresh = useRef(() => {});
  useEffect(() => {
    if (!active || !read) { setSnapshot(undefined); return; }
    let disposed = false;
    const load = async (explicit = false) => {
      if (disposed) return;
      const previous = pending.current.get(read);
      if (previous) {
        // Coalesce rapid thread changes and settings saves. Timer ticks never queue work.
        if (explicit || previous.threadId !== threadId || previous.queued) previous.queued = () => void load();
        return;
      }
      const request: PendingRead = { threadId };
      pending.current.set(read, request);
      try {
        const usage = decodeUsageSummary(await (threadId ? read(threadId) : read()));
        if (!disposed && !request.queued) {
          setSnapshot({ read, threadId, usage, concurrent: usage.concurrent, error: '' });
        }
      } catch (reason) {
        if (disposed || request.queued) return;
        const error = defaultText(reason instanceof Error && reason.message.includes('暂不支持')
          ? 'client.errors.updateTheDesktopAppToViewUsage' : 'client.errors.couldNotRefreshUsagePleaseTryAgainLater');
        setSnapshot(old => ({ read, threadId, usage: null, error,
          concurrent: old?.read === read ? old.concurrent : undefined }));
      } finally { pending.current.delete(read); request.queued?.(); }
    };
    refresh.current = () => void load(true);
    queueMicrotask(() => void load());
    const timer = setInterval(() => void load(), USAGE_REFRESH_INTERVAL_MS);
    return () => { disposed = true; refresh.current = () => {}; clearInterval(timer); };
  }, [read, active, threadId]);
  const source = active && snapshot?.read === read ? snapshot : undefined;
  const current = source?.threadId === threadId ? source : undefined;
  // Keep the pool read-only while switching threads, without exposing another thread's quota.
  const concurrent = current?.usage?.concurrent ?? (source?.concurrent
    && { ...source.concurrent, selection: { kind: 'none' as const } });
  return { usage: current?.usage ?? null, concurrent, error: current?.error ?? '', refresh: () => refresh.current() };
}
