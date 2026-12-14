import type { Thread } from '../conversation/types';
import type { CliSession, ThreadLink } from './types';
import { sessionBusy } from './hubSession';
import { activeSession, rootSession, sessionKey } from './threadLinks';

/** Show only the original directory row and borrow activity from its current backing provider. */
export function linkedDirectory(threads: Thread[], sessions: CliSession[], links: ThreadLink[] = []) {
  if (!links.length) return { threads, sessions: sessions.filter(item => !item.backing) };
  const native = new Map(threads.map(thread => [thread.id, thread]));
  const external = new Map(sessions.map(session => [sessionKey(session), session]));
  for (const link of links) {
    const root = sessionKey(rootSession(link));
    const active = sessionKey(activeSession(link));
    const live = external.get(active);
    const codex = native.get(active);
    const original = external.get(root);
    const thread = native.get(root);
    if (thread && live) native.set(root, { ...thread, updatedAt: Date.parse(live.updatedAt) / 1000,
      agentActivity: { running: sessionBusy(live), needsInput: !!(live.permissionCount || live.permissions.length) },
      status: { type: sessionBusy(live) ? 'active' : 'idle' } });
    if (original && live && original !== live) external.set(root, { ...original,
      status: live.status, updatedAt: live.updatedAt, permissions: [],
      permissionCount: live.permissionCount ?? live.permissions.length });
    if (original && codex) external.set(root, { ...original, permissions: [], permissionCount: 0,
      status: codex.status?.type === 'active' ? 'running' : 'idle',
      updatedAt: new Date(codex.updatedAt * 1000).toISOString() });
    for (const engine of ['codex', 'claude', 'gemini'] as const) {
      const id = link.sessions[engine];
      if (!id) continue;
      const key = sessionKey({ engine, id });
      if (key !== root) { native.delete(key); external.delete(key); }
    }
  }
  return { threads: [...native.values()], sessions: [...external.values()].filter(item => !item.backing) };
}
