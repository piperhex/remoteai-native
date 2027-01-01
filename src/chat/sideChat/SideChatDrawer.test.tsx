// @vitest-environment jsdom
import React, { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { SideChatOptions, SideChatRequest } from '../../../vendor/shared/conversation/sideChat/protocol';
import { testModels } from '../../../vendor/shared/conversation/testing/models';
import { persistentAstra } from '../../../vendor/shared/remote-chat/testing/settingsFixture';
import { activityItems } from '../../../vendor/shared/testing/sideChatActivity.mjs';
import type { Item } from '../../../vendor/shared/conversation/types';
import { t } from '../../i18n';
import { SideChatDrawer } from './SideChatDrawer';

const photos = vi.hoisted(() => ({ selectPhotos: vi.fn(), preparePhoto: vi.fn() }));
const record = vi.hoisted(() => vi.fn());
vi.mock('../dictation/recording', () => ({ startNativeRecording: record }));
vi.mock('../chatPhotos', () => photos);
type Children = { children?: ReactNode };
type Button = Children & { accessibilityLabel?: string; onPress: () => void; disabled?: boolean };
vi.mock('react-native', () => ({
  Platform: { OS: 'android' }, StyleSheet: { create: <T,>(styles: T) => styles },
  AppState: { addEventListener: () => ({ remove() {} }) },
  Modal: ({ visible, children }: Children & { visible: boolean }) => visible ? children : null,
  PanResponder: { create: () => ({ panHandlers: {} }) },
  View: ({ children }: Children) => <div>{children}</div>,
  Text: ({ children }: Children) => <span>{children}</span>,
  TextInput: ({ value }: { value: string }) => <textarea readOnly value={value} />,
  ActivityIndicator: () => null, Keyboard: { dismiss: vi.fn() },
  ScrollView: ({ children }: Children) => <div>{children}</div>,
  Image: ({ source }: { source: { uri: string } }) => <img src={source.uri} alt="" />,
  Pressable: ({ accessibilityLabel, disabled, onPress, children }: Button) =>
    <button aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>{children}</button>,
  useWindowDimensions: () => ({ width: 360, height: 800, fontScale: 1 }),
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null, Feather: () => null }));
vi.mock('@expo/vector-icons/Feather', () => ({ default: () => null }));
vi.mock('../../components/BottomSheet', () => ({
  BottomSheet: ({ children, hideHeader, maxWidth, onClose }: Children & {
    hideHeader?: boolean; maxWidth?: number; onClose: () => void;
  }) => <div role="dialog" style={{ maxWidth }}>
    {children}{hideHeader && <button onClick={onClose}>dismiss</button>}
  </div>,
}));
vi.mock('../../components/SheetScrollView', () => ({
  SheetScrollView: ({ children }: Children) => children, SHEET_READABLE_WIDTH: 440,
}));
vi.mock('../../components/IndicatorScrollView', () => ({ IndicatorScrollView: ({ children }: Children) => children }));
vi.mock('../ChatImage', async () => ({ ChatImageContext: (await import('react')).createContext(null) }));
vi.mock('../ChatImagePreview', () => ({ ChatImagePreviewProvider: ({ children }: Children) => children }));
vi.mock('../ChatApprovals', () => ({ ChatApproval: () => null }));
vi.mock('../ChatActivityLabel', () => ({ ChatActivityLabel: ({ text }: { text: string }) => <span>{text}</span> }));
vi.mock('../ChatToolContent', () => ({
  ChatToolContent: ({ item }: { item: Item }) => <code>{JSON.stringify(item.detailsRef)}</code>,
}));
vi.mock('../Markdown', () => ({ ChatMarkdown: ({ text }: { text: string }) => <p>{text}</p> }));
vi.mock('../CopyTextButton', () => ({
  CopyTextButton: ({ label }: { label: string }) => <button aria-label={label} />,
}));
vi.mock('./styles', () => ({ useSideStyles: () => ({ muted: {}, accent: {}, warning: {}, error: {} }) }));

const url = 'data:image/png;base64,iVBORw0KGgo=';
const asset = { uri: 'content://photo/1' };
const attach = t('client.lounge.addImage');
const send = t('client.sideChat.send');
const model = t('client.mobile.chatSettings', { value1: 'gpt-test · ' + t('client.shared.low') });
const choose = t('client.chat.set', { value1: t('client.shared.model') });
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

async function drawer() {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => callback(1));
  const host = document.createElement('div');
  const root = createRoot(host);
  roots.push(root);
  const submit = vi.fn().mockResolvedValue({ turn: { id: 'answer', status: 'inProgress', items: [] } });
  const requests: SideChatRequest[] = [];
  const options: SideChatOptions = {
    parentId: 'main', connected: true, models: [...testModels, persistentAstra], mode: 'relay',
    settings: { model: 'gpt-test', effort: 'low' },
    client: {
      subscribe: () => () => {},
      request: async <T,>(request: SideChatRequest) => {
        requests.push(request);
        if (request.action === 'list') return { supported: true, data: [] } as T;
        if (request.action === 'create') return { supported: true, id: 'child' } as T;
        if (request.action === 'send') return submit(request);
        throw new Error('Unexpected ' + request.action);
      },
    },
  };
  const render = (visible: boolean) => act(async () => root.render(
    <SideChatDrawer options={options} visible={visible} close={vi.fn()} />));
  const button = (name: string) => Array.from(host.querySelectorAll('button'))
    .find(node => (node.getAttribute('aria-label') || node.textContent) === name)!;
  const press = (name: string) => act(async () => button(name).click());
  photos.preparePhoto.mockResolvedValue({ dataUrl: url });
  photos.selectPhotos.mockResolvedValue({ canceled: false, assets: [asset] });
  await render(true);
  return { host, requests, submit, render, button, press, options };
}

it('caps both model picker layers without narrowing the side conversation', async () => {
  const { host, press } = await drawer();
  const widths = () => Array.from(host.querySelectorAll<HTMLElement>('[role="dialog"]'), node => node.style.maxWidth);
  await press(model);
  expect(widths()).toEqual(['', '440px']);
  await press(choose);
  expect(widths()).toEqual(['', '440px', '440px']);
});

it('keeps interim text out of replies and mounts only the selected child command on demand', async () => {
  const { host, submit, press, button } = await drawer();
  const items = activityItems('child', 'answer');
  submit.mockResolvedValueOnce({ turn: { id: 'answer', status: 'completed', items } });
  await press(attach);
  await press(send);
  const process = t('client.chat.viewActivityActions', { value1: 4 });
  const command = t('client.mobile.runFailed') + ' · git status --short --branch';
  expect(button(command)).toBeUndefined();
  expect(host.querySelectorAll('p')).toHaveLength(1);
  await press(process);
  expect(host.querySelectorAll('p')).toHaveLength(2);
  expect(host.querySelectorAll(`[aria-label="${t('client.chat.copyReply')}"]`)).toHaveLength(1);
  expect(host.querySelector('code')).toBeNull();
  await press(command);
  expect(JSON.parse(host.querySelector('code')!.textContent!))
    .toEqual({ threadId: 'child', turnId: 'answer', itemId: 'status' });
  await press(process);
  expect(host.querySelector('code')).toBeNull();
  expect(host.querySelector('p')?.textContent).toBe('ok');
});

it('cancels and removes photos without creating a side chat, using the remaining picker capacity', async () => {
  const { host, button, press, requests } = await drawer();
  photos.selectPhotos.mockResolvedValueOnce({ canceled: true });
  await press(attach);
  expect(photos.preparePhoto).not.toHaveBeenCalled();
  expect(button(send).disabled).toBe(true);
  await press(attach);
  expect(photos.selectPhotos).toHaveBeenLastCalledWith('library', 8);
  expect(photos.preparePhoto).toHaveBeenCalledWith(asset, 'relay');
  expect(button(send).disabled).toBe(false);
  await press(attach);
  expect(photos.selectPhotos).toHaveBeenLastCalledWith('library', 7);
  expect(host.querySelectorAll('img')).toHaveLength(2);
  await press(t('client.chat.removeImage', { value1: 1 }));
  await press(t('client.chat.removeImage', { value1: 1 }));
  expect(button(send).disabled).toBe(true);
  expect(requests.map(request => request.action)).toEqual(['list']);
});

it('restores an image and independent model, retrying only the failed turn on the same child', async () => {
  const { host, requests, render, press, options, submit } = await drawer();
  await press(model);
  await press(choose);
  await press('next-model');
  await press('dismiss');
  await press(attach);
  await render(false);
  await render(true);
  expect(host.textContent).toContain('next-model · ' + t('client.shared.high'));
  expect(options.settings).toEqual({ model: 'gpt-test', effort: 'low' });
  submit.mockRejectedValueOnce(new Error('offline'));
  await press(send);
  expect(host.textContent).toContain(t('client.sideChat.sendFailed'));
  expect(host.querySelector('img')?.getAttribute('src')).toBe(url);
  await press(send);
  expect(requests.map(request => request.action)).toEqual(['list', 'list', 'create', 'send', 'send']);
  expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
  expect(requests.at(-1)).toMatchObject({ threadId: 'main', sideId: 'child', images: [url], text: '',
    model: 'next-model', effort: 'high', localTools: true });
  expect(host.querySelector('img')).toBeNull();
});

it('adjusts effort without changing main settings or mixing access into the model picker', async () => {
  const { host, requests, press, options } = await drawer();
  await press(model);
  await press(t('client.shared.high'));
  expect(host.textContent).toContain('gpt-test · ' + t('client.shared.high'));
  await press(choose);
  await press(persistentAstra.displayName);
  expect(host.textContent).toContain(persistentAstra.displayName + ' · ' + t('client.shared.medium'));
  expect(host.textContent).not.toContain(t('client.chatSettings.speed'));
  expect(host.textContent).not.toContain(t('client.chatSettings.access'));
  await press(t('client.chat.persistentEffort'));
  await press('dismiss');
  expect(host.textContent).toContain(persistentAstra.displayName + ' · ∞');
  await press(attach);
  await press(send);
  expect(requests.at(-1)).toMatchObject({ action: 'send', threadId: 'main', sideId: 'child',
    model: persistentAstra.model, effort: 'persistent', images: [url] });
  expect(options.settings).toEqual({ model: 'gpt-test', effort: 'low' });
});

it('inherits access, changes only the side draft and submits transcribed text on demand', async () => {
  const { options, host, press, button, render, requests } = await drawer();
  const access = (label: string) => t('client.chat.access', { value1: label });
  const finish = t('client.dictation.stopRecordingAndTranscribe');
  options.settings.access = 'workspace-write';
  options.dictation = {
    subscribeAccountChange: () => () => {}, cancel: vi.fn(async () => {}),
    prepare: async () => ({ sessionId: 'sid' }), transcribe: async () => ({ text: '  voice note  ' }),
  };
  let stop!: () => void;
  const result = new Promise<Blob>(resolve => { stop = () => resolve(new Blob(['audio'])); });
  record.mockResolvedValue({ result, stop, cancel: vi.fn() });
  await render(true);
  await press(access(t('client.shared.approveForMe')));
  await press(t('client.shared.fullAccess'));
  await press('dismiss');
  expect(button(access(t('client.shared.fullAccess')))).toBeDefined();
  await press(attach);
  await press(t('client.dictation.voiceInput'));
  expect(host.textContent).toContain(' / 2:00');
  expect(button(send).disabled).toBe(true);
  await press(finish);
  expect(host.querySelector('textarea')?.value).toBe('voice note');
  expect(requests.map(request => request.action)).toEqual(['list']);
  await press(send);
  expect(requests[1]).toMatchObject({ action: 'create', access: 'danger-full-access' });
  expect(requests[2]).toMatchObject({ action: 'send', text: 'voice note', access: 'danger-full-access', images: [url] });
  expect(options.settings.access).toBe('workspace-write');
});

it('keeps an existing attachment removable and blocks sending it to a text-only host', async () => {
  const { host, requests, render, press, button, options } = await drawer();
  await press(attach);
  await render(false);
  options.enhanced = false;
  await render(true);
  expect(button(model)).toBeUndefined();
  expect(button(attach)).toBeUndefined();
  expect(button(send).disabled).toBe(true);
  expect(host.querySelector('img')?.getAttribute('src')).toBe(url);
  await press(t('client.chat.removeImage', { value1: 1 }));
  expect(host.querySelector('img')).toBeNull();
  expect(requests.map(request => request.action)).toEqual(['list', 'list']);
});
