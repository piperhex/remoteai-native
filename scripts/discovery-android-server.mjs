import { createServer } from 'node:http';

export const sampleMap = { id: 'main', name: '项目规划', revision: 1, modified: 1 };
export const sampleTopic = '周五评审';

export function createDiscoveryServer({ webhooks, clicksOnly, clicks, tabsOnly, settings }) {
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const { theme, unread } = settings();
    if (webhooks && ['/api/v1/account/webhooks', '/webhook-review'].includes(url.pathname)) {
      return webhooks.respond(request, response);
    }
    if (clicksOnly && url.pathname === '/api/v1/discovery/clicks') {
      let body = '';
      request.setEncoding('utf8');
      request.on('data', chunk => { body += chunk; });
      request.on('end', () => {
        const authenticated = request.headers.authorization === 'Bearer fixture-access';
        clicks.push({ method: request.method, authenticated, body: JSON.parse(body) });
        response.writeHead(clicks.length === 1 ? 204 : 404);
        response.end();
      });
      return;
    }
    const routes = {
      '/fixture/config': { theme }, '/sync/accounts/summary': { accounts: [] },
      '/api/v1/account/webhooks': { computers: [], hooks: [], unboundHooks: [], messages: [], pending: 0 },
      '/api/v1/notes': { entries: [] },
      '/api/v1/boards': { entries: [] },
      '/api/v1/workbooks': { entries: [] },
      '/api/v1/mind-maps': { files: tabsOnly ? [sampleMap] : [] },
      '/api/v1/mind-maps/main': { ...sampleMap, document: { id: 'root', topic: sampleTopic },
        conflict: false, replicas: {} },
      '/devices': { devices: webhooks?.devices ?? [] }, '/devices/providers': { providers: [] },
      '/auth/me': { id: 'discovery', email: 'discovery@example.test', role: 'user' },
      '/sync/ssh-profiles': [], '/sync/totp': { entries: [], tombstones: [], modifiedAt: '2026-01-01T00:00:00Z' },
      '/api/mailbox/providers': { providers: ['qq'] },
      '/api/mailbox/accounts': { accounts: unread ? [{ id: 'team', provider: 'qq', email: 'team@example.test' }] : [] },
      '/api/mailbox/unread': { counts: unread ? { team: unread } : {} },
    };
    response.writeHead(url.pathname in routes ? 200 : 503, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(routes[url.pathname] ?? { message: 'Fixture service unavailable' }));
  });
  webhooks?.listen(server);
  return server;
}
