import React, { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatProfileMenu } from './ChatProfileMenu';
import { ChatGuiUpdateSheet } from './ChatGuiUpdateSheet';
import type { GuiToolsClient } from '../../vendor/shared/remote-chat/guiTools';
import { parseGuiAccountsSnapshot, type GuiAccountsClient, type GuiAccountsSnapshot }
  from '../../vendor/shared/remote-chat/guiAccounts';

const state = vi.hoisted(() => ({ panel: 'profile' as string | null, snapshot: null as GuiAccountsSnapshot | null,
  engine: undefined as 'codex' | 'claude' | 'gemini' | undefined, select: vi.fn(async () => true),
  usage: {} as Record<string, unknown> }));
vi.mock('../../vendor/shared/cli-gui/context', () => ({
  useCliGui: () => state.engine ? { state: { engine: state.engine } } : null,
}));
vi.mock('react', async original => ({ ...await original<typeof React>(), useEffect: vi.fn(),
  useContext: () => state.usage,
  useState: (initial: unknown) => initial === null
    ? [state.panel, (value: string | null) => { state.panel = value; }] : ['', vi.fn()] ,
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
}));
vi.mock('react-native', () => ({ Pressable: 'Pressable', Text: 'Text', TextInput: 'Input', View: 'View',
  ActivityIndicator: 'Spinner', Platform: { OS: 'android' }, StyleSheet: { create: <T,>(value: T) => value } }));
vi.mock('@expo/vector-icons/Feather', () => ({ default: 'Icon' }));
vi.mock('../components/BottomSheet', () => ({ BottomSheet: 'BottomSheet' }));
vi.mock('../../vendor/shared/remote-chat/client/useGuiAccounts', () => ({ useGuiAccounts: () => ({
  loading: false, saving: false, snapshot: state.snapshot, error: '', refresh: vi.fn(), select: state.select,
}) }));
interface NodeProps {
  children?: ReactNode; accessibilityLabel?: string; onPress?: () => void; client?: GuiToolsClient;
  connected?: boolean; running?: boolean; onBack?: () => void;
  accessibilityState?: { selected?: boolean };
}
function nodes(tree: ReactNode): ReactElement<NodeProps>[] {
  return Children.toArray(tree).flatMap(child => isValidElement<NodeProps>(child)
    ? [child, ...nodes(child.props.children)] : []);
}
const props = { client: {} as GuiAccountsClient, guiTools: {} as GuiToolsClient, email: 'test@example.test',
  active: true, ready: false, running: true, chooseDevice: vi.fn() };
beforeEach(() => {
  state.panel = 'profile'; state.snapshot = null; state.engine = undefined;
  state.usage = {};
  state.select.mockClear(); vi.stubGlobal('React', React);
});
afterEach(() => vi.unstubAllGlobals());

it('shows the assigned account and keeps all concurrent choices read-only and selected', async () => {
  const { concurrentAccounts, readAccountUsage } = await import('../../vendor/shared/remote-chat/testing/concurrentAccounts');
  state.snapshot = await concurrentAccounts.read();
  state.usage = await readAccountUsage('robin') as Record<string, unknown>;
  const profile = nodes(ChatProfileMenu({ ...props, ready: true }));
  for (const text of ['ro', 'robin@example.com', 'free', 'auto']) {
    expect(profile.some(node => node.props.children === text)).toBe(true);
  }
  state.panel = 'accounts';
  const rows = nodes(ChatProfileMenu({ ...props, ready: true }))
    .filter(node => node.props.accessibilityState?.selected !== undefined);
  expect(rows.map(row => row.props.accessibilityLabel)).toEqual(['alex@example.com', 'robin@example.com', 'Team API']);
  for (const row of rows) {
    expect(row.props.accessibilityState).toEqual({ selected: true, disabled: true });
    row.props.onPress?.();
  }
  expect(state.select).not.toHaveBeenCalled();
});

it('keeps Antigravity available while waiting for the Codex assignment', async () => {
  const { managedAccountFixture } = await import('../../vendor/shared/remote-chat/testing/concurrentAccounts');
  state.snapshot = await managedAccountFixture().client.read();
  state.usage = { usage: null, refresh: vi.fn() };
  state.panel = 'accounts';
  const rows = nodes(ChatProfileMenu({ ...props, ready: true }))
    .filter(node => node.props.accessibilityState?.selected !== undefined);
  expect(rows).toHaveLength(1);
  expect(rows[0].props.accessibilityLabel).toContain('Antigravity');
  expect(rows[0].props.accessibilityState).toEqual({ selected: false, disabled: false });
});

it('lets a managed Antigravity login override concurrent assignment without changing pool membership', async () => {
  const { managedAccountFixture } = await import('../../vendor/shared/remote-chat/testing/concurrentAccounts');
  const fixture = managedAccountFixture();
  state.snapshot = await fixture.client.read();
  state.usage = await fixture.readUsage() as Record<string, unknown>;
  state.panel = 'accounts';
  state.engine = 'codex';
  const rows = nodes(ChatProfileMenu({ ...props, ready: true }))
    .filter(node => node.props.accessibilityState?.selected !== undefined);
  expect(rows).toHaveLength(4);
  const login = rows.find(row => row.props.accessibilityLabel?.includes('Antigravity'))!;
  expect(login.props.accessibilityState).toEqual({ selected: false, disabled: false });
  login.props.onPress?.();
  expect(state.select).toHaveBeenCalledWith({ kind: 'provider', id: `antigravity_${'a'.repeat(32)}`, engine: 'codex' });
  // The host can acknowledge the new selection before it publishes fresh usage.
  state.snapshot.selection = { kind: 'provider', id: `antigravity_${'a'.repeat(32)}` };
  state.panel = 'accounts';
  const next = nodes(ChatProfileMenu({ ...props, ready: true }));
  expect(next.find(row => row.props.accessibilityLabel?.includes('Antigravity'))?.props.accessibilityState)
    .toEqual({ selected: true, disabled: true });
  expect(next.some(node => node.props.children === 'auto')).toBe(false);
});

it('opens GUI updates from the avatar and forwards this computer connection and task state', () => {
  const entry = nodes(ChatProfileMenu(props)).find(node => node.props.accessibilityLabel === '更新 Codex GUI');
  expect(entry).toBeDefined(); entry?.props.onPress?.();
  const sheet = nodes(ChatProfileMenu(props)).find(node => node.type === ChatGuiUpdateSheet);
  expect(sheet?.props.client).toBe(props.guiTools); expect(sheet?.props.connected).toBe(false);
  expect(sheet?.props.running).toBe(true);
  const inactive = nodes(ChatProfileMenu({ ...props, active: false }));
  expect(inactive.some(node => node.type === ChatGuiUpdateSheet)).toBe(false);
  sheet?.props.onBack?.(); expect(state.panel).toBe('profile');
});

it('keeps the drawer avatar and account panel usable after the background service takes over', () => {
  state.snapshot = parseGuiAccountsSnapshot({ accounts: [], providers: [], selection: null });
  const profile = nodes(ChatProfileMenu({ ...props, ready: true }));
  expect(profile.some(node => node.props.accessibilityLabel === '打开头像菜单')).toBe(true);
  profile.find(node => node.props.accessibilityLabel === '切换账户')?.props.onPress?.();
  const picker = nodes(ChatProfileMenu({ ...props, ready: true }));
  expect(picker.some(node => node.props.children === '电脑上的聊天暂不可用，请在电脑上重新打开 Remote AI。')).toBe(true);
  expect(picker.some(node => node.props.children === '请先在电脑上开启本地代理，再切换账户。')).toBe(false);
  expect(picker.some(node => node.props.children === '暂无可选账户，请先在电脑上添加账户。')).toBe(false);
});

it('shows the active Claude account and scopes provider switching to the selected CLI', async () => {
  state.engine = 'claude'; state.panel = 'accounts';
  state.snapshot = { running: true, selection: { kind: 'account', id: 'internal' }, choices: [
    { kind: 'account', id: 'internal', name: 'Internal', detail: '', available: true },
    { kind: 'account', id: 'claude', name: 'Claude account', detail: '', available: true,
      accountSource: 'claudeCode', active: true },
    { kind: 'provider', id: 'team', name: 'Team API', detail: '', available: true },
  ] };
  const picker = nodes(ChatProfileMenu({ ...props, ready: true }));
  expect(picker.find(node => node.props.accessibilityLabel === 'Claude account')
    ?.props.accessibilityState?.selected).toBe(true);
  picker.find(node => node.props.accessibilityLabel === 'Team API')?.props.onPress?.();
  expect(state.select).toHaveBeenCalledWith({ kind: 'provider', id: 'team', engine: 'claude' });
});
