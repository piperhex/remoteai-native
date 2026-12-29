// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { ChatTools } from './ChatTools';
import type { GuiToolsClient } from '../../vendor/shared/remote-chat/guiTools';

vi.mock('react-native', () => ({ Keyboard: { dismiss: vi.fn() } }));
vi.mock('./ProjectBrowserWindow', () => ({ useHasProjectBrowserWindowHost: () => true }));
vi.mock('./ChatToolsMenu', () => ({ ChatToolsMenu: (props: {
  opened: Record<string, boolean>; openFiles: () => void; openGit: () => void; openDesktop: () => void;
  visible: boolean; changeMenu: (open: boolean) => void; openSideChat?: () => void;
}) => <nav data-open={props.visible}><button onClick={() => props.changeMenu(false)}>dismiss</button>
  {props.openSideChat && <button onClick={props.openSideChat}>side</button>}
  <button onClick={props.openFiles}>files</button><button onClick={props.openGit}>git</button>
  <button onClick={props.openDesktop}>desktop</button><output>{JSON.stringify(props.opened)}</output></nav> }));
vi.mock('./ChatTerminal', () => ({ ChatTerminal: () => null }));
vi.mock('./sideChat/SideChatDrawer', () => ({ SideChatDrawer: ({ visible }: { visible: boolean }) =>
  <section data-tool="sideChat" hidden={!visible} /> }));
vi.mock('./portMapping/PortMappings', () => ({ PortMappings: () => null }));
vi.mock('./ProjectBrowser', () => ({ ProjectBrowser: (props: {
  cwd: string; active: boolean; onClose: () => void; onHide: () => void; onPrepared?: () => void;
}) => <RetainedView {...props} name="files" /> }));
vi.mock('./git/ChatGit', () => ({ ChatGit: (props: {
  cwd: string; active: boolean; onClose: () => void; onHide: () => void;
}) => <RetainedView {...props} name="git" /> }));
vi.mock('./desktop/RemoteDesktop', () => ({ RemoteDesktop: (props: {
  active: boolean; keepAlive: boolean; hide: () => void; close: () => void;
}) => <section data-tool="desktop" hidden={!props.active} data-alive={props.keepAlive}>
  <button onClick={props.hide}>hide</button><button onClick={props.close}>close</button></section> }));

function RetainedView(props: {
  name: string; cwd: string; active: boolean; onHide: () => void; onClose: () => void; onPrepared?: () => void;
}) {
  const [draft, setDraft] = useState(0);
  return <section data-tool={props.name} data-cwd={props.cwd} hidden={!props.active}>
    {props.onPrepared && <button onClick={props.onPrepared}>paint</button>}
    <button onClick={() => setDraft(value => value + 1)}>edit</button><output>{draft}</output>
    <button onClick={props.onHide}>hide</button><button onClick={props.onClose}>close</button>
  </section>;
}
vi.stubGlobal('React', React);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await act(async () => root.unmount()); });
const click = (host: Element, label: string) => act(async () => {
  Array.from(host.querySelectorAll('button')).find(button => button.textContent === label)!.click();
});
function fixture(sideChat?: React.ComponentProps<typeof ChatTools>['sideChat']) {
  const host = document.createElement('div');
  const root = createRoot(host); roots.push(root);
  const client = { terminal: { list: async () => [] } } as unknown as GuiToolsClient;
  return { host, render: (cwd = '/first', active = true, foreground = true) => act(async () => root.render(
    <ChatTools client={client} cwd={cwd} scope="device" connected active={active} foreground={foreground}
      sideChat={sideChat} />)) };
}

it('opens side chat only when available, hides other tools, and dismisses it on navigation', async () => {
  const legacy = fixture();
  await legacy.render();
  expect(legacy.host.querySelector('[data-tool="sideChat"]')).toBeNull();
  const test = fixture({ client: { request: vi.fn(), subscribe: vi.fn() }, parentId: 'main',
    connected: true, settings: { model: 'model', effort: 'high' } });
  await test.render();
  const drawer = test.host.querySelector('[data-tool="sideChat"]')!;
  expect(drawer.hasAttribute('hidden')).toBe(true);
  await click(test.host, 'git');
  await click(test.host, 'side');
  expect(drawer.hasAttribute('hidden')).toBe(false);
  expect(test.host.querySelector('[data-tool="git"]')!.hasAttribute('hidden')).toBe(true);
  await test.render('/first', false);
  await test.render();
  expect(drawer.hasAttribute('hidden')).toBe(true);
});

it('keeps Git and file drafts across dismiss, navigation and project switches; X releases only that project', async () => {
  const test = fixture(); await test.render();
  for (const tool of ['files', 'git']) {
    await click(test.host.querySelector('nav')!, tool);
    const first = test.host.querySelector(`[data-tool="${tool}"]`)!;
    if (tool === 'files') await click(first, 'paint');
    await click(first, 'edit'); await click(first, 'hide');
    expect(first.hasAttribute('hidden')).toBe(true);
    expect(test.host.querySelector('nav output')!.textContent).toContain(`"${tool}":true`);
    await test.render('/second'); await click(test.host.querySelector('nav')!, tool);
    expect(test.host.querySelectorAll(`[data-tool="${tool}"]`)).toHaveLength(2);
    if (tool === 'files') await click(test.host.querySelector('[data-cwd="/second"]')!, 'paint');
    await test.render('/first', false); await test.render();
    await click(test.host.querySelector('nav')!, tool);
    expect(first.hasAttribute('hidden')).toBe(false);
    expect(first.querySelector('output')!.textContent).toBe('1');
    await click(first, 'close');
    expect(test.host.contains(first)).toBe(false);
    await test.render();
  }
});

it('presents a fresh file browser only after paint and drops a cancelled preparation', async () => {
  const test = fixture(); await test.render();
  const menu = test.host.querySelector('nav')!;
  const browser = () => test.host.querySelector('[data-tool="files"]')!;
  await click(menu, 'files');
  expect(menu.getAttribute('data-open')).toBe('true');
  expect(browser().hasAttribute('hidden')).toBe(true);
  await click(menu, 'dismiss');
  expect(browser()).toBeNull();
  await click(menu, 'files');
  const prepared = browser();
  await click(prepared, 'paint');
  expect(menu.getAttribute('data-open')).toBe('false');
  expect(browser()).toBe(prepared);
  expect(prepared.hasAttribute('hidden')).toBe(false);
  await click(prepared, 'close');
  await click(menu, 'files');
  expect(browser()).not.toBe(prepared);
  expect(browser().hasAttribute('hidden')).toBe(true);
  await test.render('/other');
  expect(browser()).toBeNull();
});

it('keeps the desktop session mounted while hidden, navigating and backgrounded until explicit X', async () => {
  const test = fixture(); await test.render();
  await click(test.host.querySelector('nav')!, 'desktop');
  const desktop = test.host.querySelector('[data-tool="desktop"]')!;
  await click(desktop, 'hide');
  for (const [active, foreground] of [[false, true], [true, false], [true, true]]) {
    await test.render('/first', active, foreground);
    expect(test.host.contains(desktop)).toBe(true);
    expect(desktop.getAttribute('data-alive')).toBe('true');
    expect(desktop.hasAttribute('hidden')).toBe(true);
  }
  await click(test.host.querySelector('nav')!, 'desktop');
  expect(desktop.hasAttribute('hidden')).toBe(false);
  await click(desktop, 'close');
  expect(test.host.contains(desktop)).toBe(false);
  expect(test.host.querySelector('nav output')!.textContent).toContain('"desktop":false');
});
