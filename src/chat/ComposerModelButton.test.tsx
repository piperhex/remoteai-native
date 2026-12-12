import React, { type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { initialSettings, persistentAstra } from '../../vendor/shared/remote-chat/testing/settingsFixture';
import { ComposerModelButton } from './ComposerModelButton';

vi.mock('@expo/vector-icons/Feather', () => ({ default: () => null }));
vi.mock('react-native', () => ({
  Platform: { OS: 'android' }, StyleSheet: { create: <T,>(styles: T) => styles },
  Pressable: ({ children }: { children: ReactNode }) => children,
  Text: ({ children }: { children: ReactNode }) => children,
}));
afterEach(() => vi.unstubAllGlobals());

it('leaves the full model and effort label for native text layout to fit', () => {
  vi.stubGlobal('React', React);
  const selection = { ...initialSettings, model: persistentAstra.model, effort: 'ultra' };
  const label = renderToStaticMarkup(<ComposerModelButton models={[persistentAstra]} selection={selection}
    compact={false} onPress={vi.fn()} />);
  expect(label).toBe('GPT-6.3-Astra · Ultra');
});
