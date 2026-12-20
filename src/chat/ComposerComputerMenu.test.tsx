import React, { type ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ComposerComputerMenu } from './ComposerComputerMenu';
import type { RemoteComputer } from '../../vendor/shared/conversation/computerReferences';
import { androidDeviceFixtures, remoteComputerFixtures } from '../../vendor/shared/testing/remoteComputers';

vi.mock('../../vendor/shared/chat/useComputerCandidates', () => ({
  useComputerCandidates: () => ({ items: [...remoteComputerFixtures, ...androidDeviceFixtures], loading: false, error: '' }),
}));
vi.mock('../components/ScrollIndicatorThumb', () => ({ ScrollIndicatorThumb: () => null }));
vi.mock('../androidDevice/bridge', () => ({ useDeviceAccess: () => ({
  deviceId: 'phone-basic', online: true, mode: 'basic',
}) }));
const show = vi.hoisted(() => vi.fn());
vi.mock('../androidDevice/panels', () => ({ useDevicePanel: () => show }));
vi.mock('react-native', () => ({ FlatList: 'List', Pressable: 'Button', Text: 'Text', View: 'View',
  Platform: { OS: 'android' } }));
vi.mock('@expo/vector-icons/Feather', () => ({ default: 'Icon' }));
vi.mock('../theme/styles', () => ({ createThemedStyles: () => () => ({}) }));
vi.mock('../theme/store', () => ({ useThemeColor: () => () => '#777' }));
vi.mock('../i18n', async original => ({ ...await original<typeof import('../i18n')>(), useLanguage() {} }));
beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => vi.unstubAllGlobals());

function render(query: string, ready = true) {
  const choose = vi.fn();
  const tree = ComposerComputerMenu({ query, ready, load: async () => remoteComputerFixtures, choose, close: vi.fn() });
  const list = tree.props.children[1] as ReactElement<{
    data: RemoteComputer[]; keyboardShouldPersistTaps: string;
    renderItem: (options: { item: RemoteComputer }) => ReactElement<{
      children: ReactElement<{ onPress: () => void; disabled: boolean }>[];
    }>;
  }>;
  return { choose, list };
}

it('filters targets by ID and inserts the selected computer while retaining keyboard taps', () => {
  const { list, choose } = render('dev-pc');
  expect(list.props.data).toHaveLength(1);
  expect(list.props.keyboardShouldPersistTaps).toBe('always');
  list.props.renderItem({ item: list.props.data[0] }).props.children[0].props.onPress();
  expect(choose).toHaveBeenCalledExactlyOnceWith({ kind: 'computer',
    name: '开发电脑', path: 'remote-computer://dev-pc-01' });
});

it('disables unavailable targets and hides targets when disconnected', () => {
  const { list } = render('电脑');
  expect(list.props.data.map(item => list.props.renderItem({ item }).props.children[0].props.disabled)).toEqual([false, true, true]);
  expect(render('', false).list.props.data).toEqual([]);
});

it('selects unpaired Android devices for basic actions and opens settings only for this phone', () => {
  const { list, choose } = render('安卓');
  expect(list.props.data).toHaveLength(4);
  const rows = list.props.data.map(item => list.props.renderItem({ item }).props.children);
  expect(rows.map(([button]) => button.props.disabled)).toEqual([false, false, false, true]);
  const local = rows.find(([, settings]) => settings)!;
  expect(rows.filter(([, settings]) => settings)).toHaveLength(1);
  local[1].props.onPress();
  expect(show).toHaveBeenCalledWith('wifi');
  expect(choose).not.toHaveBeenCalled();
  local[0].props.onPress();
  expect(choose).toHaveBeenCalledWith({ kind: 'computer', name: '随身手机',
    devicePlatform: 'android', path: 'remote-computer://phone-basic' });
});
