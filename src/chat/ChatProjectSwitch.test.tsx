import React, { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatProjectSwitch } from './ChatProjectSwitch';
import { ChatProjectPicker } from './ChatProjectPicker';
import { GitProjectSheet } from './git/GitProjectSheet';
import { ChatProjectBranch } from './ChatProjectBranch';
import { SheetFlatList } from '../components/SheetScrollView';
import { ChatController } from '../../vendor/shared/remote-chat/client/controller';
import type { ChatProject } from '../../vendor/shared/remote-chat/client/types';
import type { ProjectSwitchProps } from '../../vendor/shared/remote-chat/client/useProjectSwitch';

const hooks = vi.hoisted(() => ({ cursor: 0, states: [] as unknown[], effectCursor: 0,
  effects: [] as Array<{ dependencies: unknown[]; cleanup?: () => void }>, pending: [] as Array<() => void> }));
vi.mock('react', async original => ({ ...await original<typeof React>(),
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
  useMemo: (read: () => unknown) => read(),
  useState: (initial: unknown) => {
    const index = hooks.cursor++;
    if (!(index in hooks.states)) hooks.states[index] = initial;
    return [hooks.states[index], (next: unknown) => {
      hooks.states[index] = typeof next === 'function' ? next(hooks.states[index]) : next;
    }];
  },
  useEffect: (effect: () => (() => void) | void, dependencies: unknown[]) => {
    const index = hooks.effectCursor++;
    const previous = hooks.effects[index];
    if (previous && dependencies.every((value, offset) => Object.is(value, previous.dependencies[offset]))) return;
    hooks.pending.push(() => {
      previous?.cleanup?.();
      hooks.effects[index] = { dependencies, cleanup: effect() || undefined };
    });
  },
}));
vi.mock('react-native', () => ({ Text: 'Text', View: 'View', Pressable: 'Pressable',
  ActivityIndicator: 'Spinner', Keyboard: { dismiss: vi.fn() }, Platform: { OS: 'android' },
  StyleSheet: { create: <T,>(styles: T) => styles } }));
vi.mock('@expo/vector-icons/Feather', () => ({ default: 'Icon' }));
vi.mock('../components/BottomSheet', () => ({ BottomSheet: 'Sheet' }));
vi.mock('../components/SheetScrollView', () => ({
  SheetFlatList: 'List', SheetInset: 'Inset', SHEET_READABLE_WIDTH: 440,
}));
vi.mock('./ChatProjectPicker', () => ({ ChatProjectPicker: 'DirectoryPicker' }));
vi.mock('./git/GitProjectSheet', () => ({ GitProjectSheet: 'GitProjectSheet' }));

interface Props {
  children?: ReactNode; accessibilityLabel?: string; disabled?: boolean; onPress?: () => void;
  maxWidth?: number;
  data?: ChatProject[]; renderItem?: (input: { item: ChatProject }) => ReactElement<Props>;
  actions?: Array<{ label: string; onPress: () => void }>;
  ListHeaderComponent?: ReactNode;
}
function descendants(node: ReactNode): ReactElement<Props>[] {
  return Children.toArray(node).flatMap(child => isValidElement<Props>(child)
    ? [child, ...descendants(child.props.children)] : []);
}
const saved = { cwd: '/work/saved', label: '已有项目' };
const request = vi.fn(async (_method: string, input?: unknown): Promise<unknown> => {
  const body = input as { operation: string; cwd: string };
  return body.operation === 'guiProjects' ? [saved] : { cwd: body.cwd, label: 'chosen' };
});
let controller: ChatController;
let workspace: ProjectSwitchProps['workspace'];
function render(foreground = true) {
  hooks.cursor = 0; hooks.effectCursor = 0;
  const nodes = descendants(ChatProjectSwitch({
    state: controller.snapshot(), controller, active: foreground, pickerActive: true, workspace,
  }));
  hooks.pending.splice(0).forEach(effect => effect());
  return nodes;
}
const trigger = () => render().find(node => node.props.accessibilityLabel === '选择项目')!;
async function open() {
  trigger().props.onPress!(); render();
  await Promise.resolve(); await Promise.resolve();
  return render();
}
beforeEach(() => {
  vi.stubGlobal('React', React);
  hooks.states = []; hooks.effects = []; hooks.pending = [];
  request.mockClear();
  workspace = undefined;
  controller = new ChatController(() => ({ start() {}, stop() {},
    request: async <T,>(method: string, input?: unknown) => await request(method, input) as T }));
  Object.assign(controller.snapshot(), { ready: true,
    threads: [{ id: 'old', ...saved, preview: '', updatedAt: 1 }] });
});
afterEach(() => {
  hooks.effects.forEach(effect => effect.cleanup?.());
  controller.stop(); vi.unstubAllGlobals();
});

it('offers saved projects once and applies the choice without starting a conversation', async () => {
  expect(request).not.toHaveBeenCalled();
  const nodes = await open();
  expect(nodes.find(node => node.props.actions)?.props.maxWidth).toBe(440);
  const list = nodes.find(node => node.type === SheetFlatList)!;
  expect(list.props.data).toEqual([saved]);
  list.props.renderItem!({ item: saved }).props.onPress!();
  await Promise.resolve(); await Promise.resolve();
  expect(request).toHaveBeenCalledWith('request', {
    operation: 'guiProjectSelect', cwd: saved.cwd, threadId: undefined,
  });
  expect(controller.snapshot()).toMatchObject({ selected: null, draftProject: { cwd: saved.cwd } });
  expect(request.mock.calls.some(([, input]) => (input as { operation: string }).operation === 'start')).toBe(false);
});

it('keeps folder selection across backgrounding, pauses branch polling and respects cancellation', async () => {
  Object.assign(controller.snapshot(), { draftProject: saved });
  const sheet = (await open()).find(node => node.props.actions)!;
  sheet.props.actions!.find(action => action.label === '新建项目')!.onPress();
  const background = render(false);
  expect(background.some(node => node.type === ChatProjectPicker)).toBe(true);
  expect(background.some(node => node.type === ChatProjectBranch)).toBe(false);
  const resumed = render();
  expect(resumed.some(node => node.type === ChatProjectBranch)).toBe(true);
  const directory = resumed.find(node => node.type === ChatProjectPicker)!;
  const props = directory.props as React.ComponentProps<typeof ChatProjectPicker>;
  expect(props.title).toBe('新建项目');
  expect(props.cwd).toBe(saved.cwd);
  expect(props.load).toBe(controller.loadProjectDirectories);
  props.close();
  expect(render().some(node => node.type === ChatProjectPicker)).toBe(false);
  expect(controller.snapshot().draftProject).toEqual(saved);
});

it('offers a Git project after a folder and selects the checked out directory on the same computer', async () => {
  const sheet = (await open()).find(node => node.props.actions)!;
  expect(sheet.props.actions!.map(action => action.label)).toEqual(['新建项目', '新建 Git 项目']);
  sheet.props.actions![1].onPress();
  const git = render().find(node => node.type === GitProjectSheet)!;
  const props = git.props as React.ComponentProps<typeof GitProjectSheet>;
  expect(props.sync).toBe(controller.guiTools.git.sync);
  expect(props.load).toBe(controller.loadProjectDirectories);
  props.choose({ cwd: '/work/project', label: 'project' });
  expect(request).toHaveBeenCalledWith('request', { operation: 'guiProjectSelect', cwd: '/work/project' });
  expect(render().some(node => node.type === GitProjectSheet)).toBe(false);
});

it('keeps a running Git project mounted during reconnect but closes an idle form on disconnect', async () => {
  const sheet = (await open()).find(node => node.props.actions)!;
  sheet.props.actions![1].onPress();
  const git = () => render().find(node => node.type === GitProjectSheet)?.props as
    React.ComponentProps<typeof GitProjectSheet> | undefined;
  const original = git()!;
  expect(original.connected).toBe(true);
  original.onBusyChange!(true);
  Object.assign(controller.snapshot(), { ready: false });
  expect(git()?.connected).toBe(false);
  Object.assign(controller.snapshot(), { ready: true });
  expect(git()?.sync).toBe(original.sync);
  expect(git()?.connected).toBe(true);
  original.onBusyChange!(false);
  Object.assign(controller.snapshot(), { ready: false });
  expect(git()).toBeUndefined();
  Object.assign(controller.snapshot(), { ready: true });
  expect(git()).toBeUndefined();
});

it('prevents switching while a conversation is running', () => {
  Object.assign(controller.snapshot(), { selected: { id: 'running', ...saved, preview: '', updatedAt: 1,
    turns: [{ id: 'turn', status: 'inProgress', items: [] }] } });
  expect(trigger().props.disabled).toBe(true);
  trigger().props.onPress!();
  expect(render().some(node => node.type === SheetFlatList)).toBe(false);
  expect(request).not.toHaveBeenCalled();
});

it('clears the draft project without starting a conversation or changing saved projects', async () => {
  Object.assign(controller.snapshot(), { draftProject: saved });
  const list = (await open()).find(node => node.type === SheetFlatList)!;
  const option = descendants(list.props.ListHeaderComponent)
    .find(node => node.props.accessibilityLabel === '未归属项目')!;
  request.mockClear();
  option.props.onPress!();
  await Promise.resolve();
  expect(controller.snapshot().draftProject).toBeNull();
  expect(request).not.toHaveBeenCalled();
  expect(render().some(node => node.type === SheetFlatList)).toBe(false);
});

it('moves an existing conversation out of its project while preserving the selected conversation', async () => {
  Object.assign(controller.snapshot(), { selected: { id: 'old', ...saved, preview: '', updatedAt: 1 } });
  const list = (await open()).find(node => node.type === SheetFlatList)!;
  const option = descendants(list.props.ListHeaderComponent)
    .find(node => node.props.accessibilityLabel === '未归属项目')!;
  option.props.onPress!();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  expect(request).toHaveBeenCalledWith('request', {
    operation: 'guiProjectSelect', threadId: 'old', cwd: '', removeFromGroup: true,
  });
  expect(controller.snapshot().selected).toMatchObject({ id: 'old', cwd: '' });
  expect(controller.snapshot().threads.find(thread => thread.id === 'old')?.cwd).toBe('');
});

it('keeps the conversation in its project and shows the error when leaving the project fails', async () => {
  Object.assign(controller.snapshot(), { selected: { id: 'old', ...saved, preview: '', updatedAt: 1 } });
  const list = (await open()).find(node => node.type === SheetFlatList)!;
  request.mockRejectedValueOnce(new Error('Cannot move this conversation'));
  descendants(list.props.ListHeaderComponent).find(node => node.props.accessibilityLabel === '未归属项目')!
    .props.onPress!();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  render();
  await Promise.resolve(); await Promise.resolve();
  expect(controller.snapshot().selected).toMatchObject({ id: 'old', cwd: saved.cwd });
  expect(render().some(node => node.props.children === 'Cannot move this conversation')).toBe(true);
});

it('routes CLI project choices and clearing only to the CLI workspace', async () => {
  Object.assign(controller.snapshot(), { selected: { id: 'codex', cwd: '/codex', preview: '', updatedAt: 1 },
    draftProject: { cwd: '/codex-draft', label: 'Codex draft' } });
  const choose = vi.fn();
  workspace = { cwd: '/cli-project', disabled: false, choose };
  const list = (await open()).find(node => node.type === SheetFlatList)!;
  expect(list.props.data).toContainEqual({ cwd: '/cli-project', label: 'cli-project' });
  request.mockClear();
  list.props.renderItem!({ item: saved }).props.onPress!();
  expect(choose).toHaveBeenCalledWith(saved.cwd);
  const reopened = (await open()).find(node => node.type === SheetFlatList)!;
  descendants(reopened.props.ListHeaderComponent)
    .find(node => node.props.accessibilityLabel === '未归属项目')!.props.onPress!();
  expect(choose).toHaveBeenLastCalledWith('');
  expect(request.mock.calls.every(([, input]) => (input as { operation: string }).operation === 'guiProjects')).toBe(true);
  expect(controller.snapshot().selected?.cwd).toBe('/codex');
});

it('locks a CLI conversation project without using the unrelated Codex selection state', async () => {
  workspace = { cwd: saved.cwd, disabled: true, choose: vi.fn() };
  expect(trigger().props.disabled).toBe(true);
  trigger().props.onPress!();
  expect(render().some(node => node.type === SheetFlatList)).toBe(false);
  expect(workspace.choose).not.toHaveBeenCalled();
});
