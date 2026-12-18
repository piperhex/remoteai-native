import { DirectoryJournal } from '../chat/directory/journal';
import { DIRECTORY_EVENT, type DirectoryCheckpoint } from '../chat/directory/protocol';
import { directoryScope, sidebarEntries, summaryEntry, type ChatDirectoryEntry } from '../chat/directory/documents';
import { initialPage, projectKey, type ProjectPage } from '../chat/directory/projects';
import { ProjectIndex } from '../chat/directory/projectIndex';
import { chatHandshake } from '../remote-chat/handshake';
import type { GuiEvent, Thread } from '../conversation/types';
import { projectFixtureThreads } from './projectRows';
import { createDirectoryFixture } from './directoryFixture';

type Request = { operation?: string; checkpoint?: DirectoryCheckpoint; action?: string; projectPage?: ProjectPage;
  compact?: boolean; request?: { action: string }; query?: { archived: boolean } };

/** Native uses an in-memory peer. Browser tests inject the real desktop host with the same synthetic rows. */
export function createProjectFixture(serve?: (body: Record<string, unknown>) => Promise<unknown>) {
  const fallback = createDirectoryFixture();
  const index = new ProjectIndex(new Map());
  const rows = new Map(projectFixtureThreads.map(row => [row.id, { ...row }]));
  const scope = directoryScope({ archived: false, search: '', projects: true });
  const journal = new DirectoryJournal<ChatDirectoryEntry>({ epoch: 'test', stream: 'test', scope });
  const metrics: { operation: string; bytes: number; summaries: number; keys?: string[] }[] = [];
  let event: (value: GuiEvent) => void = () => {};
  for (const row of rows.values()) index.upsert({ ...row, key: projectKey(row.cwd) });
  const entries = (threads: Thread[]) => [...threads.map(summaryEntry), ...sidebarEntries({
    revision: 1, readState: {}, threads: Object.fromEntries(threads.map(t => [t.id, { title: t.name!, cwd: t.cwd,
      projectName: t.cwd.split('/').at(-1)!, running: false }])),
  }, new Set(threads.map(t => t.id)), value => value)];
  function reply(body: Request) {
    const page = body.checkpoint ? body.projectPage : initialPage(index.headings(), body.compact);
    if (page) {
      const ids = index.select(page, 30);
      ids.forEach(id => index.mark(id));
      journal.commit([...entries(ids.map(id => rows.get(id)!)), ...index.headings(),
        { key: '@page', kind: 'page', cursor: null, complete: true }]);
    }
    return body.checkpoint ? journal.resume(body.checkpoint) : journal.snapshot();
  }
  return {
    metrics,
    listen: (listener: typeof event) => { event = listener; },
    async request<T>(method: string, value?: unknown): Promise<T> {
      if (method === 'connect') return { ...chatHandshake, approvals: [] } as T;
      const body = value as Request;
      if (body.operation === 'cliGui') return { status: 'missing' } as T;
      if (body.operation !== 'chatDirectory') return fallback.request(method, value);
      const result = (serve ? await serve(body) : reply(body)) as { entries?: ChatDirectoryEntry[];
        upserts?: ChatDirectoryEntry[] };
      metrics.push({ operation: body.action!, bytes: new TextEncoder().encode(JSON.stringify(result)).byteLength,
        summaries: (result.entries ?? result.upserts ?? []).filter(e => e.kind === 'thread').length,
        keys: body.projectPage?.keys });
      return result as T;
    },
    rename() {
      const first = rows.get('project-0')!;
      first.name = '改名已同步（测试）';
      const batch = journal.commit(entries([first]));
      if (batch) event({ method: DIRECTORY_EVENT, params: batch as GuiEvent['params'] });
    },
  };
}
