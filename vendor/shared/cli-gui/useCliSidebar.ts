import { useCallback, useEffect, useMemo } from 'react';
import type { Thread } from '../conversation/types';
import { orderThreadsByActivity } from '../chat/threadOrder';
import { useCliGui } from './context';
import type { CliSession } from './types';
import { sessionBusy } from './hubSession';
import { linkedDirectory } from './linkedDirectory';

export function cliSidebarThread(session: CliSession): Thread {
  return { id: `cli:${session.engine}:${session.id}`, name: session.title, preview: session.title,
    cwd: session.cwd, updatedAt: Date.parse(session.updatedAt) / 1000,
    status: { type: sessionBusy(session) ? 'active' : 'idle' } };
}

/** Feed CLI conversations into the host's existing project grouping, ordering and row layout. */
export function useCliSidebar({ threads, archived, query = '' }: {
  threads: Thread[]; archived: boolean; query?: string;
}) {
  const cli = useCliGui();
  const { threads: visible, sessions } = useMemo(() =>
    linkedDirectory(threads, cli?.state.sessions ?? [], cli?.state.links),
      [threads, cli?.state.sessions, cli?.state.links]);
  useEffect(() => { cli?.controller.filter(archived, query); }, [archived, query, cli?.controller]);
  useEffect(() => {
    cli?.controller.setListVisible(true);
    return () => cli?.controller.setListVisible(false);
  }, [cli?.controller]);
  const entries = useMemo(() => new Map((sessions ?? [])
    .filter(session => session.archived === archived
      && `${session.title} ${session.cwd}`.toLowerCase().includes(query.trim().toLowerCase()))
    .map(session => [cliSidebarThread(session).id, session])), [sessions, archived, query]);
  const combined = useMemo(() => !entries.size ? visible : orderThreadsByActivity([
    ...visible, ...Array.from(entries.values(), cliSidebarThread),
  ], { isRunning: thread => thread.status?.type === 'active' }), [visible, entries]);
  const selected = cli?.state.origin ? cliSidebarThread(cli.state.origin) : null;
  const more = cli?.state.listMore;
  const hasMore = useCallback((threads: Thread[]) => threads.some(thread => {
    const session = entries.get(thread.id);
    return session && more?.[session.engine];
  }), [entries, more]);
  return { threads: combined, selected, session: (thread: Thread) => entries.get(thread.id), hasMore };
}
