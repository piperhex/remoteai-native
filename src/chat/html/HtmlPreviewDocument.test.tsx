import * as React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { HtmlPreviewDocument } from './HtmlPreviewDocument';
import type { PreparedHtml } from './HtmlPreparation';
import type { HtmlImageLink } from '../../../vendor/shared/file-preview/htmlImageLinks';

const state = vi.hoisted(() => ({ prepared: undefined as PreparedHtml | undefined, loading: true, inject: vi.fn(),
  image: null as HtmlImageLink | null }));
vi.mock('react', async original => ({ ...await original<typeof React>(),
  useRef: () => ({ current: { injectJavaScript: state.inject } }), useMemo: (create: () => unknown) => create(),
  useState: (initial: unknown) => initial === null
    ? [state.image, (value: HtmlImageLink | null) => { state.image = value; }] : initial === true
    ? [state.loading, (value: boolean) => { state.loading = value; }]
    : [state.prepared, (value: PreparedHtml) => { state.prepared = value; }],
}));
vi.mock('react-native', () => ({ View: 'View', Text: 'Text', ActivityIndicator: 'Spinner', Platform: { OS: 'android' } }));
vi.mock('react-native-webview', () => ({ WebView: 'WebView' }));
vi.mock('../../theme/store', () => ({ useThemeColor: () => (color: string) => color }));
vi.mock('./HtmlPreparation', () => ({ HtmlPreparation: 'Prepare' }));
vi.mock('./HtmlImagePreview', () => ({ HtmlImagePreview: 'ImagePreview' }));
const context = { path: 'F:/report/index.html', threadId: 'thread',
  client: { open: vi.fn(), read: vi.fn(), close: vi.fn() } };
const html = '<img src="relative.png"><script>document.title="Preview"</script>';
const document = { html, failed: false, channel: 'test', hasMedia: false };
type Props = { children?: React.ReactNode; source?: { html: string }; onLoadEnd: () => void;
  onShouldStartLoadWithRequest: (request: { url: string }) => boolean; [key: string]: unknown };
function nodes(value: unknown): React.ReactElement<Props>[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!React.isValidElement<Props>(value)) return [];
  return [value, ...nodes(value.props.children)];
}
const render = () => nodes(HtmlPreviewDocument({ text: html, context, onError: vi.fn() }));
beforeEach(() => {
  vi.stubGlobal('React', React);
  state.prepared = undefined; state.loading = true; state.image = null; state.inject.mockClear();
});

it('shows a loading icon until dependencies and the rendered WebView are ready', () => {
  expect(render().some(node => node.type === 'Spinner')).toBe(true);
  expect(render().some(node => node.type === 'Prepare')).toBe(true);
  expect(render().some(node => node.type === 'WebView')).toBe(false);
  state.prepared = document;
  expect(render().some(node => node.type === 'Prepare')).toBe(false);
  const view = render().find(node => node.type === 'WebView')!;
  expect(view.props.source?.html).toBe(state.prepared.html);
  expect(render().some(node => node.type === 'Spinner')).toBe(true);
  view.props.onLoadEnd();
  expect(render().some(node => node.type === 'Spinner')).toBe(false);
  expect(state.inject).toHaveBeenCalledWith(expect.stringContaining('"type":"complete"'));
});

it('shows the page before media, then releases the parser without replacing the document on partial failure', () => {
  state.prepared = { ...document, hasMedia: true };
  const view = render().find(node => node.type === 'WebView')!;
  expect(render().find(node => node.type === 'Prepare')?.props.startMedia).toBe(false);
  view.props.onLoadEnd();
  const parser = render().find(node => node.type === 'Prepare')!.props;
  expect(parser.startMedia).toBe(true);
  expect(render().some(node => node.type === 'Spinner')).toBe(false);
  (parser.update as (message: object) => void)({ id: '0', channel: 'test', attribute: 'src', value: 'data:,' });
  expect(state.inject).toHaveBeenCalledWith(expect.stringContaining('window.postMessage('));
  (parser.complete as (failed: boolean) => void)(true);
  expect(state.inject).toHaveBeenLastCalledWith(expect.stringContaining('"type":"complete"'));
  expect(render().some(node => node.type === 'Prepare')).toBe(false);
  expect(render().find(node => node.type === 'WebView')!.props.source).toEqual(view.props.source);
  expect(render().some(node => node.props.accessibilityRole === 'alert')).toBe(true);
});

it('opens only registered image links and preserves the HTML document when the image is closed', () => {
  const link = { url: 'https://html-preview.invalid/image/0', path: 'F:/report/original.png', description: 'Original' };
  state.prepared = { ...document, imageLinks: [link] };
  const props = render().find(node => node.type === 'WebView')!.props;
  expect(props.onShouldStartLoadWithRequest({ url: `${link.url}?path=/secret.png` })).toBe(false);
  expect(state.image).toBeNull();
  expect(props.onShouldStartLoadWithRequest({ url: link.url })).toBe(false);
  const image = render().find(node => node.type === 'ImagePreview')!;
  expect(image.props.link).toBe(link);
  expect(render().find(node => node.type === 'WebView')!.props.source).toEqual(props.source);
  (image.props.close as () => void)();
  expect(state.image).toBeNull();
  expect(render().find(node => node.type === 'WebView')!.props.source).toEqual(props.source);
});

it('never gives the rendered page a native bridge, files, cookies, permissions or external navigation', () => {
  state.prepared = document;
  const props = render().find(node => node.type === 'WebView')!.props;
  expect(props).toMatchObject({ incognito: true, allowFileAccess: false,
    allowFileAccessFromFileURLs: false, allowUniversalAccessFromFileURLs: false,
    sharedCookiesEnabled: false, thirdPartyCookiesEnabled: false, originWhitelist: ['*'],
    javaScriptCanOpenWindowsAutomatically: false, setSupportMultipleWindows: false,
    geolocationEnabled: false, mediaCapturePermissionGrantType: 'deny' });
  expect(props.onMessage).toBeUndefined();
  for (const url of ['about:blank', 'about:blank#section']) {
    expect(props.onShouldStartLoadWithRequest({ url })).toBe(true);
  }
  for (const url of ['https://example.com', 'file:///private/data', 'intent://app', 'javascript:alert(1)']) {
    expect(props.onShouldStartLoadWithRequest({ url })).toBe(false);
  }
});
