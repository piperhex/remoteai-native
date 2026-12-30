import { useEffect, useRef, useState } from 'react';
import { getGuiToolWatch } from '../toolUpdates';
import { sameToolSnapshot } from '../sameToolSnapshot';
import type { ConcurrentUsage, ReadUsage, UsageSummary } from '../usage';
import { decodeUsageSummary } from '../usageSummary';
import { defaultText } from '../../localization/messages';

interface PendingRead { queued?: () => void }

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
    let revision = 0;
    let last: UsageSummary | string | undefined;
    const accept = (value: unknown) => {
      const usage = decodeUsageSummary(value);
      if (sameToolSnapshot(last, usage)) return;
      last = usage;
      setSnapshot({ read, threadId, usage, concurrent: usage.concurrent, error: '' });
    };
    const failed = (reason: unknown) => {
      const error = defaultText(reason instanceof Error && reason.message.includes('暂不支持')
        ? 'client.errors.updateTheDesktopAppToViewUsage' : 'client.errors.couldNotRefreshUsagePleaseTryAgainLater');
      if (last === error) return;
      last = error;
      setSnapshot(old => ({ read, threadId, usage: null, error,
        concurrent: old?.read === read ? old.concurrent : undefined }));
    };
    const load = async () => {
      if (disposed) return;
      const previous = pending.current.get(read);
      if (previous) {
        // Only the latest explicit refresh or thread selection may follow a pending request.
        previous.queued = () => void load();
        return;
      }
      const request: PendingRead = {};
      pending.current.set(read, request);
      const token = revision;
      try {
        const value = await (threadId ? read(threadId) : read());
        if (!disposed && !request.queued && revision === token) accept(value);
      } catch (reason) {
        if (!disposed && !request.queued && revision === token) failed(reason);
      } finally { pending.current.delete(read); request.queued?.(); }
    };
    refresh.current = () => void load();
    const watch = getGuiToolWatch(read);
    const stop = watch?.({ operation: 'usageSummary', ...(threadId && { threadId }) }, value => {
      if (disposed) return;
      revision++;
      try { accept(value); } catch (error) { failed(error); }
    }, refresh.current);
    if (!watch) queueMicrotask(() => void load());
    return () => { disposed = true; refresh.current = () => {}; stop?.(); };
  }, [read, active, threadId]);
  const source = active && snapshot?.read === read ? snapshot : undefined;
  const current = source?.threadId === threadId ? source : undefined;
  // Keep the pool read-only while switching threads, without exposing another thread's quota.
  const concurrent = current?.usage?.concurrent ?? (source?.concurrent
    && { ...source.concurrent, selection: { kind: 'none' as const } });
  return { usage: current?.usage ?? null, concurrent, error: current?.error ?? '', refresh: () => refresh.current() };
}
