import type { CliSession, ExternalEngine } from './types';
import type { Thread } from '../conversation/types';

export function cliSummary(session: CliSession): CliSession {
  return { id: session.id, engine: session.engine, title: session.title.slice(0, 500), cwd: session.cwd,
    ...(session.phoneId && { phoneId: session.phoneId }),
    ...(session.backing && { backing: true }), ...(session.fixedModel && { fixedModel: true }),
    model: session.model, effort: session.effort, metricsSessionId: session.metricsSessionId,
    status: session.status, updatedAt: session.updatedAt,
    archived: session.archived, permissions: [], permissionCount: session.permissionCount ?? session.permissions.length };
}
export const cliScope = (engine: ExternalEngine, archived: boolean, search = '', projects = false) =>
  JSON.stringify([engine, archived, search, ...(projects ? ['projects'] : [])]);
export function cliDirectoryScope(query: {
  engine: ExternalEngine; archived: boolean; search?: string; projects?: boolean; phoneId?: string;
}) {
  const scope = cliScope(query.engine, query.archived, query.search, query.projects);
  return query.phoneId ? JSON.stringify([scope, 'phone', query.phoneId]) : scope;
}
export const cliKey = (session: Pick<CliSession, 'engine' | 'id'>) => `${session.engine}:${session.id}`;

export function cliEnginesInThreads(threads: Thread[], sessions: CliSession[]) {
  const ids = new Set(threads.map(thread => thread.id));
  return [...new Set(sessions.filter(session => ids.has(`cli:${cliKey(session)}`)).map(session => session.engine))];
}
