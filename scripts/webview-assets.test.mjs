import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { expect, it, vi } from 'vitest';

// These integration tests parse complete production documents, including the offline PDF assets.
const DOCUMENT_TEST_TIMEOUT = 15_000;

function openDocument(name) {
  const errors = [];
  const messages = [];
  const console = new VirtualConsole();
  console.on('jsdomError', error => {
    // jsdom does not support all of the editor's CSS; this test exercises its JS runtime.
    if (error.type !== 'css parsing') errors.push(error.message);
  });
  const html = readFileSync(new URL(`../assets/${name}.html`, import.meta.url), 'utf8');
  const dom = new JSDOM(html, { url: 'https://webview.test', runScripts: 'dangerously',
    pretendToBeVisual: true, virtualConsole: console, beforeParse(window) {
      if (name === 'git' || name === 'webhooks') {
        // Ant Design probes scrollbar pseudo-elements, which jsdom does not implement.
        const getStyle = window.getComputedStyle.bind(window);
        window.getComputedStyle = node => getStyle(node);
      }
      window.ReactNativeWebView = { postMessage: message => messages.push(message) };
      window.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
      window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      window.TextEncoder = TextEncoder;
      window.TextDecoder = TextDecoder;
      window.DOMMatrix = class {};
      window.Range.prototype.getClientRects = () => [];
      window.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0 });
    } });
  return { dom, errors, messages };
}

it('opens the offline Git document and keeps workflow actions and language tied to the host', async () => {
  const { dom, errors, messages } = openDocument('git');
  const requestLog = () => messages.map(JSON.parse);
  const sent = new Set();
  try {
    const receive = dom.window.nativeGitMessage;
    expect(requestLog()).toContainEqual({ type: 'ready' });
    const settings = { type: 'settings', cwd: '/project', language: 'en', connected: true,
      active: true, mode: 'light', fontScale: 1, checks: true, downloads: true };
    receive(settings);
    const replies = {
      settings: { autoMessage: false, revision: 0 },
      repository: { syncVersion: 1, branches: [], remotes: [], upstream: null, ahead: 0, behind: 0 },
      changes: { root: '/project', branch: 'main', head: 'a'.repeat(40),
        files: [{ path: 'file.ts', status: 'MM', version: 'v1', conflict: false }] },
      history: { commits: [], hasMore: false },
      staging: { kind: 'options', messages: ['Previous change'], template: '', author: '', signed: false },
    };
    const panel = () => dom.window.document.querySelector('.chat-git');
    const snapshots = { guiGitSettings: replies.settings, guiGitRepository: replies.repository,
      guiGitChanges: replies.changes, guiGitHistory: replies.history };
    await vi.waitFor(() => {
      for (const item of requestLog().filter(entry => entry.type === 'watch' && !sent.has(entry.id))) {
        expect(Object.hasOwn(snapshots, item.input.operation), item.input.operation).toBe(true);
        if (item.input.operation !== 'guiGitSettings') expect(item.input.cwd).toBe(settings.cwd);
        sent.add(item.id);
        receive({ type: 'reply', id: item.id, data: snapshots[item.input.operation] });
      }
      for (const item of requestLog().filter(entry => entry.type === 'request' && !sent.has(entry.id))) {
        expect(Object.hasOwn(replies, item.method), item.method).toBe(true);
        if (item.method === 'staging') expect(item.args).toEqual(['/project', { action: 'options' }]);
        sent.add(item.id);
        receive({ type: 'reply', id: item.id, data: replies[item.method] });
      }
      expect(errors).toEqual([]);
      expect(panel()?.querySelector('button[aria-label="Select staged only"] svg')).toBeTruthy();
      expect(panel()?.querySelector('[role="tab"][data-view="history"]')?.textContent).toBe('Log');
      expect(panel()?.querySelector('.git-amend-dropdown')?.disabled).toBe(false);
    }, { timeout: 5000 });
    receive({ ...settings, language: 'zh', mode: 'dark', fontScale: 1.3 });
    await vi.waitFor(() => {
      expect(panel()?.querySelector('button[aria-label="仅选已暂存"] svg')).toBeTruthy();
      expect(panel()?.querySelector('[role="tab"][data-view="history"]')?.textContent).toBe('日志');
      expect(panel()?.querySelector('.git-generate-message')?.getAttribute('aria-label')).toBe('AI 生成');
    });
    expect(dom.window.document.documentElement.dataset.theme).toBe('dark');
    expect(requestLog().filter(item => item.type === 'watch').map(item => item.input.operation))
      .toContain('guiGitChanges');
    expect(requestLog()).toContainEqual({ type: 'mounted' });
    expect(errors).toEqual([]);
  } finally { dom.window.close(); }
}, DOCUMENT_TEST_TIMEOUT);

it('updates the packaged Webhook inbox on host changes without periodic snapshot requests', async () => {
  vi.useFakeTimers();
  const { dom, errors, messages } = openDocument('webhooks');
  const requests = () => messages.map(JSON.parse).filter(message => message.type === 'request');
  const receive = dom.window.nativeWebhookMessage;
  const settings = { type: 'settings', language: 'en', mode: 'light', fontScale: 1, active: true };
  const answer = async count => {
    await vi.waitFor(() => expect(requests()).toHaveLength(count));
    const request = requests().at(-1);
    expect(request.method).toBe('snapshot');
    receive({ type: 'reply', id: request.id, data: { messages: [], hooks: [], computers: [] } });
    await vi.advanceTimersByTimeAsync(180_000);
    expect(requests()).toHaveLength(count);
  };
  try {
    expect(messages.map(JSON.parse)).toContainEqual({ type: 'ready' });
    receive(settings);
    await answer(1);
    expect(messages.map(JSON.parse)).toContainEqual({ type: 'mounted' });
    receive({ type: 'changed' });
    await answer(2);
    expect(errors).toEqual([]);
  } finally { dom.window.close(); vi.useRealTimers(); }
}, DOCUMENT_TEST_TIMEOUT);

it('renders the packaged file browser, handles directory replies and acknowledges close', async () => {
  const { dom, errors, messages } = openDocument('project-browser');
  try {
    const receive = dom.window.projectBrowserMessage;
    expect(messages.map(JSON.parse)).toContainEqual({ type: 'ready' });
    receive({ type: 'settings', cwd: 'C:/project', language: 'zh', connected: true,
      autoSaveDelay: 0, theme: {}, labels: {}, capabilities: {} });
    await vi.waitFor(() => {
      expect(errors).toEqual([]);
      expect(dom.window.document.querySelector('.pf-browser')).not.toBeNull();
      expect(messages.map(JSON.parse).some(message => message.action === 'list')).toBe(true);
    });
    const request = messages.map(JSON.parse).find(message => message.action === 'list');
    receive({ type: 'reply', id: request.id, data: { directory: 'C:/project', parent: null,
      entries: [{ name: 'src', path: 'C:/project/src', directory: true }], truncated: false } });
    await vi.waitFor(() => expect(dom.window.document.querySelector('.pf-browser')?.textContent).toContain('src'));
    receive({ type: 'close' });
    await vi.waitFor(() => expect(messages.map(JSON.parse).some(message => message.type === 'closed')).toBe(true));
    expect(errors).toEqual([]);
  } finally { dom.window.close(); }
}, DOCUMENT_TEST_TIMEOUT);

it('renders packaged JSON attachments with the same React instance as their icons and renderer', async () => {
  const { dom, errors, messages } = openDocument('lounge-document');
  try {
    expect(messages).toContain('ready');
    dom.window.loungeDocument({ name: 'example.json', mime: 'application/json', language: 'zh', dark: false,
      base64: Buffer.from('{"status":"ok"}').toString('base64') });
    await vi.waitFor(() => {
      expect(errors).toEqual([]);
      expect(dom.window.document.querySelector('.json-file-preview svg')).not.toBeNull();
    });
    await vi.waitFor(() => expect(dom.window.document.querySelector('.cm-content')?.textContent).toContain('status'));
    expect(errors).toEqual([]);
  } finally { dom.window.close(); }
}, DOCUMENT_TEST_TIMEOUT);
