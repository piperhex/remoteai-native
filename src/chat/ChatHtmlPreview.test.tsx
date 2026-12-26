import * as React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ChatHtmlPreview, isHtmlPath } from './ChatHtmlPreview';

const state = vi.hoisted(() => ({ mode: 'preview', failedId: undefined as string | undefined, id: 'preview' }));
vi.mock('expo-crypto', () => ({ randomUUID: () => state.id }));
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof React>(),
  useMemo: (create: () => unknown) => create(),
  useState: (initial: unknown) => initial === 'preview'
    ? [state.mode, (mode: string) => { state.mode = mode; }]
    : [state.failedId, (id?: string) => { state.failedId = id; }],

  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
}));
vi.mock('react-native', () => ({ Pressable: 'Button', Text: 'Text', View: 'View',
  Platform: { OS: 'android' },
  StyleSheet: { create: <T,>(styles: T) => styles }, useWindowDimensions: () => ({ height: 800 }),
}));
vi.mock('./html/HtmlPreviewDocument', () => ({ HtmlPreviewDocument: 'Preview' }));
vi.mock('../components/SheetScrollView', () => ({ SheetScrollView: 'ScrollView' }));
vi.mock('./ChatCodeBlock', () => ({ ChatCodeBlock: 'Code' }));

const html = '<!doctype html><html><body><svg></svg><script>document.title = "Preview"</script></body></html>';
type NodeProps = {
  children?: React.ReactNode; onPress: () => void; onError: () => void;
  onShouldStartLoadWithRequest: (request: { url: string }) => boolean;
  source?: { html: string }; text?: string; [key: string]: unknown;
};
function descendants(value: unknown): React.ReactElement<NodeProps>[] {
  if (Array.isArray(value)) return value.flatMap(descendants);
  if (!React.isValidElement<NodeProps>(value)) return [];
  return [value, ...descendants(value.props.children)];
}
function render() { return descendants(ChatHtmlPreview({ text: html })); }
function button(label: string) {
  return render().find(node => node.type === 'Button' && descendants(node.props.children)
    .some(child => child.props.children === label))!;
}

beforeEach(() => {
  vi.stubGlobal('React', React);
  state.mode = 'preview'; state.failedId = undefined; state.id = 'preview';
});

it('recognizes HTML and HTM files without treating other source files as pages', () => {
  for (const path of ['index.html', 'C:\\site\\INDEX.HTM', '/tmp/页面.HTML', 'page.xhtml']) expect(isHtmlPath(path)).toBe(true);
  for (const path of ['index.html.txt', 'source.ts']) expect(isHtmlPath(path)).toBe(false);
});

it('opens the rendered page by default and allows switching to source and back', () => {
  expect(render().find(node => node.type === 'Preview')?.props.text).toBe(html);
  expect(render().some(node => node.type === 'Code')).toBe(false);
  button('源码').props.onPress();
  expect(render().some(node => node.type === 'Preview')).toBe(false);
  expect(render().find(node => node.type === 'Code')?.props.text).toBe(html);
  button('预览').props.onPress();
  expect(render().some(node => node.type === 'Preview')).toBe(true);
});

it('offers a retry and keeps source available after a rendering error', () => {
  render().find(node => node.type === 'Preview')!.props.onError();
  expect(render().some(node => node.props.accessibilityRole === 'alert')).toBe(true);
  button('源码').props.onPress();
  expect(render().find(node => node.type === 'Code')?.props.text).toBe(html);
  button('预览').props.onPress();
  button('重新预览').props.onPress();
  expect(render().some(node => node.type === 'Preview')).toBe(true);
});

it('does not cover a new document with a late failure from an earlier one', () => {
  const previous = render().find(node => node.type === 'Preview')!;
  state.id = 'next';
  previous.props.onError();
  const next = descendants(ChatHtmlPreview({ text: '<h1>Next</h1>' })).find(node => node.type === 'Preview');
  expect(next?.key).toBe('next');
});

it('wraps generated HTML source without trimming or modifying what can be copied', () => {
  const dense = '<!doctype html>\n' + '<img src="item.png">'.repeat(600);
  const source = (text: string) => descendants(ChatHtmlPreview({ source: true, text }))
    .find(node => node.type === 'Code')!.props;
  expect(source(dense)).toMatchObject({ text: dense, defaultWrap: true, lineNumbers: true });
  expect(source(html).defaultWrap).toBe(false);
});
