import { afterEach, expect, it, vi } from 'vitest';
import { tabletMouseInput } from './tabletMouseInput';

afterEach(() => { vi.useRealTimers(); });

it('targets the Windows cursor before each click and groups the move and button events together', async () => {
  const send = vi.fn();
  const mouse = tabletMouseInput(send);
  mouse.follow(0.2, 0.4);
  expect(mouse.pointer.getSnapshot()).toEqual({ x: 0.2, y: 0.4 });
  expect(send).not.toHaveBeenCalled();
  mouse.pointer.click('right');
  await Promise.resolve();
  expect(send.mock.calls).toEqual([[[
    { kind: 'move', x: 0.2, y: 0.4 },
    { kind: 'button', button: 'right', down: true },
    { kind: 'button', button: 'right', down: false },
  ]]]);
  mouse.wheel(-120, true);
  await Promise.resolve();
  expect(send).toHaveBeenLastCalledWith([
    { kind: 'move', x: 0.2, y: 0.4 }, { kind: 'wheel', horizontal: true, delta: -120 },
  ]);
  mouse.reset();
});

it('ignores stale Windows echoes while moving, then follows the latest host position without sending it back', () => {
  vi.useFakeTimers();
  const send = vi.fn();
  const mouse = tabletMouseInput(send);
  mouse.pointer.move(10, 10, 100, 100);
  mouse.follow(0, 0);
  expect(mouse.pointer.getSnapshot()).toEqual({ x: 0.6, y: 0.6 });
  vi.advanceTimersByTime(30);
  mouse.follow(0.3, 0.5);
  mouse.follow(0.4, 0.7);
  vi.advanceTimersByTime(30);
  expect(mouse.pointer.getSnapshot()).toEqual({ x: 0.6, y: 0.6 });
  vi.advanceTimersByTime(160);
  expect(mouse.pointer.getSnapshot()).toEqual({ x: 0.4, y: 0.7 });
  mouse.reset();
  expect(send.mock.calls).toEqual([[[{ kind: 'move', x: 0.6, y: 0.6 }]]]);
});

it('releases a latched drag exactly once before switching modes and cancels delayed echoes', async () => {
  vi.useFakeTimers();
  const send = vi.fn();
  const mouse = tabletMouseInput(send);
  mouse.pointer.button('left', true);
  await Promise.resolve();
  mouse.follow(0, 0);
  vi.advanceTimersByTime(200);
  mouse.follow(1, 1);
  expect(mouse.pointer.getSnapshot()).toEqual({ x: 0.5, y: 0.5 });
  mouse.pointer.absolute(0.8, 0.9);
  mouse.follow(0.3, 0.4);
  mouse.reset();
  mouse.reset();
  await Promise.resolve();
  vi.runAllTimers();
  expect(mouse.pointer.getSnapshot()).toEqual({ x: 0.8, y: 0.9 });
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith([
    { kind: 'move', x: 0.8, y: 0.9 }, { kind: 'button', button: 'left', down: false },
  ]);
});
