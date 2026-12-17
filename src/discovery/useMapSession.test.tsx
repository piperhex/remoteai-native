// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useMapSession } from './useMapSession';

it('delivers a hidden WebView startup once on resume without replaying hidden commands or resetting later edits', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const root = createRoot(document.createElement('div'));
  const events: unknown[] = [];
  const editor = {
    open() {
      events.push('open');
      return () => { events.push('close'); };
    },
    receive(message: unknown) { events.push(message); },
  };
  let receive!: ReturnType<typeof useMapSession>;
  function Page({ active }: { active: boolean }) {
    receive = useMapSession(editor, active);
    return null;
  }
  const show = (active: boolean) => act(() => root.render(<Page active={active} />));
  try {
    show(true);
    show(false);
    receive('{"type":"ready"}');
    receive('{"type":"back"}');
    expect(events).toEqual(['open', 'close']);
    show(true);
    expect(events.splice(0)).toEqual(['open', 'close', 'open', { type: 'ready' }]);
    receive('{"type":"edit"}');
    show(false);
    show(true);
    expect(events).toEqual([{ type: 'edit' }, 'close', 'open']);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
