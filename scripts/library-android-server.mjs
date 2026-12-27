import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { serveMaps } from './mind-map-files-android.mjs';

export const top = '项目资料', child = '春季发布会', other = '归档';
const folder = (title, parentId = '') => ({ title, id: randomUUID(), parentId });

function directory() {
  const root = folder(top);
  const folders = [root, folder(child, root.id), folder(other)];
  let tree = { revision: 1, folders, placements: [] };
  const entries = new Map();
  async function handle(req, path, id) {
    if (id !== 'tree' && path.startsWith('/api/v1/mind-maps')) {
      const result = await serveMaps(req, path);
      return id ? result : { ...result, tree };
    }
    if (!id) return { entries: [...entries.values()], tree };
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (id === 'tree') {
      if (data.revision !== tree.revision) return { tree, conflict: true };
      tree = { ...data, revision: tree.revision + 1 };
      return { tree, conflict: false };
    }
    const prior = entries.get(id);
    if (data.revision !== (prior?.revision ?? 0)) return { entry: prior, conflict: true };
    const entry = { ...data, id, modified: Date.now(), revision: data.revision + 1 };
    entries.set(id, entry);
    return { entry, conflict: false };
  }
  return {
    handle, get tree() { return tree; },
    populate() {
      const extra = Array.from({ length: 28 }, (_, i) => folder('资料 ' + String(i + 1).padStart(2, '0')));
      tree = { ...tree, revision: tree.revision + 1, folders: [...tree.folders, ...extra] };
    },
  };
}

/** One isolated Discover account, with a separate directory for each service. */
export async function serveLibraries({
  routes: extraRoutes, upgrade, email = 'discovery@example.test', shortMenu = false,
} = {}) {
  let theme = 'light';
  const libraries = { boards: directory(), workbooks: directory(), mindMap: directory(), notes: directory() };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const path = url.pathname;
    const routes = {
      '/fixture/config': { theme, email, shortMenu }, '/sync/accounts/summary': { accounts: [] },
      '/devices': { devices: [] }, '/devices/providers': { providers: [] },
      '/auth/me': { id: 'discovery', email, role: 'user' },
      '/api/mailbox/providers': { providers: [] }, '/api/mailbox/accounts': { accounts: [] },
      '/sync/mind-map/limits': { mindMapRequestMaxKiB: 1024, mindMapNodeLimit: 6000,
        mindMapAttachmentLimit: 512, mindMapAttachmentMaxMiB: 32 },
      ...extraRoutes,
    };
    if (path === '/fixture/state') theme = url.searchParams.get('theme') || theme;
    const [, , , service, id] = path.split('/');
    const library = libraries[service === 'mind-maps' ? 'mindMap' : service];
    const result = library && path.startsWith('/api/v1/') ? await library.handle(req, path, id) : routes[path];
    if (typeof result === 'function') return result(res);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result || {}));
  });
  if (upgrade) server.on('upgrade', upgrade);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { libraries, port: String(server.address().port), close: () => server.close() };
}
