import React, { type ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ComposerComputerMenu } from './ComposerComputerMenu';
import type { RemoteComputer } from '../../vendor/shared/conversation/computerReferences';
import { remoteComputerFixtures } from '../../vendor/shared/testing/remoteComputers';

vi.mock('../../vendor/shared/chat/useComputerCandidates', () => ({
  useComputerCandidates: () => ({ items: remoteComputerFixtures, loading: false, error: '' }),
}));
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
    renderItem: (options: { item: RemoteComputer }) => ReactElement<{ onPress: () => void; disabled: boolean }>;
  }>;
  return { choose, list };
}

it('filters targets by ID and inserts the selected computer while retaining keyboard taps', () => {
  const { list, choose } = render('dev-pc');
  expect(list.props.data).toHaveLength(1);
  expect(list.props.keyboardShouldPersistTaps).toBe('always');
  list.props.renderItem({ item: list.props.data[0] }).props.onPress();
  expect(choose).toHaveBeenCalledExactlyOnceWith({ kind: 'computer',
    name: '开发电脑', path: 'remote-computer://dev-pc-01' });
});

it('disables unavailable targets and hides targets when disconnected', () => {
  const { list } = render('');
  expect(list.props.data.map(item => list.props.renderItem({ item }).props.disabled)).toEqual([false, true, true]);
  expect(render('', false).list.props.data).toEqual([]);
});
