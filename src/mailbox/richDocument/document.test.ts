// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { richMailDocument } from './document.generated';
import type { RichDocumentInput } from './runtime';

const style = { color: '#222', muted: '#555', surface: '#fff', line: '#ccc', accent: '#080', size: 1,
  canvas: '#eee', tint: '#cec' };
const base = { style, language: 'en' };
const postMessage = vi.fn();
declare global {
  interface Window {
    displayMail(input: RichDocumentInput): void;
    enableMailEditor(enabled: boolean): void;
  }
}

beforeEach(() => {
  document.open();
  document.write(richMailDocument);
  document.close();
  const script = document.querySelector('script')!.textContent!;
  const policy = document.querySelector('meta[http-equiv]')!.getAttribute('content')!;
  expect(policy).toContain("script-src 'sha256-" + createHash('sha256').update(script).digest('base64') + "'");
  vi.stubGlobal('ReactNativeWebView', { postMessage });
  vi.stubGlobal('ResizeObserver', class { observe() {} });
  Object.defineProperty(document, 'queryCommandState', { configurable: true, value: () => false });
  window.eval(script);
});
afterEach(() => { vi.unstubAllGlobals(); postMessage.mockClear(); document.body.replaceChildren(); });

it('renders mail structure, exposes the reply action and preserves sender-provided text literally', () => {
  window.displayMail({ ...base, reader: {
    title: '<h1>Report</h1>', fields: [], initial: 'P', source: '', date: '', avatar: ['', ''],
    html: '<h2>Notes</h2><p><b>First</b></p><img src="https://example.test/image" alt="Illustration">',
    text: 'Notes', truncated: '', reply: 'Reply',
  } });
  expect(document.querySelector('.subject')?.textContent).toBe('<h1>Report</h1>');
  expect(document.querySelector('article h2')?.textContent).toBe('Notes');
  expect(document.querySelector('article b')?.textContent).toBe('First');
  expect(document.querySelector('article img')?.getAttribute('src')).toBe('https://example.test/image');
  expect(document.querySelector('article img')?.getAttribute('alt')).toBe('Illustration');
  document.querySelector('button')!.click();
  expect(postMessage).toHaveBeenCalledWith(JSON.stringify({ type: 'reply' }));
});

it('renders address fields as text and toggles extra recipients independently of reply', () => {
  const people = [{ name: '<img src=x>', email: 'a@example.test' }, { name: 'Doe, Ana', email: 'b@example.test' }];
  window.displayMail({ ...base, reader: {
    title: 'Group', initial: 'P', source: 'Received by me', date: 'Today', avatar: ['', ''],
    fields: [{ field: 'to', label: 'To', people, visible: 1, more: 'More', less: 'Less' }],
    text: 'Hello', html: '', truncated: '', reply: 'Reply',
  } });
  const header = document.querySelector('header')!;
  const button = header.querySelector('button')!;
  expect(header.querySelector('img')).toBeNull();
  expect(header.textContent).toContain('<img src=x>');
  expect(header.textContent).not.toContain('b@example.test');
  button.focus();
  button.click();
  expect(document.activeElement).toBe(button);
  expect(header.textContent).toContain('b@example.test');
  expect(button.getAttribute('aria-expanded')).toBe('true');
  button.click();
  expect(document.activeElement).toBe(button);
  expect(header.textContent).not.toContain('b@example.test');
  expect(postMessage).not.toHaveBeenCalled();
});

it('renders plain mail as Markdown, keeping template paragraphs and literal HTML', () => {
  window.displayMail({ ...base, reader: {
    title: 'Update', fields: [], initial: 'P', source: '', date: '', avatar: ['', ''],
    html: '', text: 'Hello,\n        \n\n    \n\n\n            **News** <b>today</b>\n\n<https://example.test/sky>',
    truncated: '', reply: 'Reply',
  } });
  const article = document.querySelector('article')!;
  expect(Array.from(article.querySelectorAll('p'), p => p.textContent)).toEqual([
    'Hello,', 'News <b>today</b>', 'https://example.test/sky',
  ]);
  expect(article.querySelector('strong')?.textContent).toBe('News');
  expect(article.querySelector('a')?.href).toBe('https://example.test/sky');
  expect(article.querySelector('b')).toBeNull();
});

it('preserves nested layout tables, links and lists in an HTML bulletin', () => {
  const html = '<table><tr><td><table><tr><td><b>Sky watch</b></td></tr></table>' +
    '<ul><li><a href="https://example.test/map">Star map</a></li></ul></td></tr></table>';
  window.displayMail({ ...base, reader: {
    title: 'Sky notes', fields: [], initial: 'O', source: '', date: '', avatar: ['', ''],
    html, text: 'Plain bulletin', truncated: '', reply: 'Reply',
  } });
  expect(document.querySelector('article table td table td b')?.textContent).toBe('Sky watch');
  expect(document.querySelector('article table td ul li a')?.getAttribute('href')).toBe('https://example.test/map');
});

it('emits separately usable HTML and plain text, and disables all controls during submission', async () => {
  window.displayMail({ ...base, editor: {
    body: '', html: '<p><b>Draft</b></p>', label: 'Body', toolbar: 'Format', formats: {
      bold: 'Bold', italic: 'Italic', underline: 'Underline', insertOrderedList: 'Numbers', insertUnorderedList: 'Bullets',
    },
  } });
  const area = document.querySelector<HTMLElement>('[role=textbox]')!;
  expect(document.querySelectorAll('[role=toolbar] button')).toHaveLength(5);
  expect(area.querySelector('b')?.textContent).toBe('Draft');
  area.innerHTML = '<b>Updated</b>';
  Object.defineProperty(area, 'innerText', { value: 'Updated', configurable: true });
  area.dispatchEvent(new Event('input'));
  expect(postMessage).toHaveBeenLastCalledWith(JSON.stringify({ type: 'change', body: 'Updated', html: '<b>Updated</b>' }));
  Object.defineProperty(document, 'execCommand', { configurable: true, value: () => {
    area.innerHTML = '<i><b>Updated</b></i>';
    return true;
  } });
  document.querySelector<HTMLButtonElement>('button.italic')!.click();
  expect(postMessage).toHaveBeenLastCalledWith(JSON.stringify({
    type: 'change', body: 'Updated', html: '<i><b>Updated</b></i>',
  }));
  area.innerHTML = '<div>Replacement</div>';
  Object.defineProperty(area, 'innerText', { value: 'Replacement', configurable: true });
  await Promise.resolve();
  expect(postMessage).toHaveBeenLastCalledWith(JSON.stringify({
    type: 'change', body: 'Replacement', html: '<div>Replacement</div>',
  }));
  window.enableMailEditor(false);
  expect(area.contentEditable).toBe('false');
  expect(document.querySelectorAll('button:disabled')).toHaveLength(5);
});
