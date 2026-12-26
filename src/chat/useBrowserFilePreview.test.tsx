// @vitest-environment jsdom
import React, { act, createContext } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Alert } from 'react-native';
import { useBrowserFilePreview } from './useBrowserFilePreview';
import { useChatImagePreview } from './ChatImagePreview';
import { NativeBrowserContext } from '../browser/context';
import type { ChatFileOptions } from './ChatFilePreview';
import type { NativeBrowserResource } from '../browser/browserTabs';

const preview = vi.hoisted(() => vi.fn());
vi.mock('./ChatFilePreview', () => ({ ChatFileContext: createContext(null), FilePreviewContent: (props: unknown) => {
  preview(props);
  const openImage = useChatImagePreview();
  return <button onClick={() => openImage({ source: 'photo.png', thumbnail: 'file:///photo.png',
    description: 'Document image', options: null })}>Open image</button>;
} }));
vi.mock('./ChatImage', () => ({ ChatImageContext: createContext(null) }));
vi.mock('react-native', () => ({ Keyboard: { dismiss: vi.fn() }, Alert: { alert: vi.fn() } }));
vi.mock('../i18n', () => ({ t: (key: string) => key }));
vi.mock('./ImageViewer', () => ({ ImageViewer: ({ description }: { description: string }) => <div>{description}</div> }));
vi.stubGlobal('React', React);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

it('creates a new scoped resource on each click and updates retained connection readiness', () => {
  const root = createRoot(document.createElement('div'));
  const resources: NativeBrowserResource[] = [];
  const browser = { open: vi.fn(), openTab: vi.fn(), close: vi.fn(), visible: false, hasBottomNavigation: false,
    openResource: (resource: NativeBrowserResource) => { resources.push(resource); } };
  const options: ChatFileOptions = { threadId: 'original', ready: true, load: vi.fn(),
    files: { open: vi.fn(), read: vi.fn(), close: vi.fn() }, videos: { open: vi.fn(), read: vi.fn(), close: vi.fn() } };
  let open!: ReturnType<typeof useBrowserFilePreview>;
  function Harness({ ready }: { ready: boolean }) { open = useBrowserFilePreview({ ...options, ready }); return null; }
  const render = (ready: boolean) => act(() => root.render(
    <NativeBrowserContext.Provider value={browser}><Harness ready={ready} /></NativeBrowserContext.Provider>));
  render(true);
  act(() => { open?.({ path: 'C:/report.md', line: 4 }); open?.({ path: 'C:/report.md', line: 4 }); });
  expect(resources).toHaveLength(2);
  expect(resources[0]).not.toBe(resources[1]);
  expect(resources[0].url).toBe('file:///C:/report.md');
  const tab = document.createElement('div');
  const page = createRoot(tab);
  const renderTab = (active: boolean) => act(() => page.render(resources[0].render({ active, close: vi.fn() })));
  renderTab(true);
  expect(preview.mock.calls.at(-1)?.[0]).toMatchObject({ threadId: 'original', ready: true,
    file: { path: 'C:/report.md', line: 4 }, embedded: true, active: true });
  act(() => tab.querySelector('button')!.click());
  expect(tab.textContent).toContain('Document image');
  renderTab(false);
  expect(tab.textContent).not.toContain('Document image');
  render(false);
  expect(preview.mock.calls.at(-1)?.[0]).toMatchObject({ threadId: 'original', ready: false });
  act(() => open?.({ path: 'C:/report.pptx' }));
  act(() => page.render(resources[2].render({ active: true, close: vi.fn() })));
  const dirty = preview.mock.calls.at(-1)?.[0].onDirtyChange;
  dirty(true);
  const close = vi.fn();
  resources[2].beforeDiscard?.(close);
  expect(close).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalledWith('report.pptx', 'client.presentations.discardHint',
    [expect.objectContaining({ style: 'cancel' }), expect.objectContaining({ onPress: close })]);
  dirty(false);
  expect(resources[2].beforeDiscard).toBeUndefined();
  act(() => page.unmount());
  act(() => root.unmount());
});
