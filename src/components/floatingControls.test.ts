import { expect, it } from 'vitest';
import { floatingControls, FULLSCREEN_CONTROL_SIZE as side, type Point } from './floatingControls';

const landscape = { width: 820, height: 390 };
const portrait = { width: 390, height: 820 };
const safe = { top: 24, right: 16, bottom: 30, left: 16 };
const tools = (size = landscape, saved?: Point) =>
  floatingControls(size, safe, { layout: 'tools', menuHeight: side, saved });

it('opens all five controls inward at either edge and keeps the statistics in the opposite corner', () => {
  const initial = tools();
  expect(initial.position).toEqual({ x: 760, y: 24 });
  expect(initial.menuStyle).toMatchObject({ left: 532, top: 24, width: 220 });
  expect(initial.detailStyle).toMatchObject({ left: 16, bottom: 30 });
  const saved = initial.save({ x: -120, y: 570 });
  expect(saved).toEqual({ x: 0, y: 1 });
  const moved = tools(landscape, saved);
  expect(moved.position).toEqual({ x: 16, y: 316 });
  expect(moved.menuStyle).toMatchObject({ left: 68, top: 316, width: 220 });
  expect(moved.detailStyle).toMatchObject({ right: 16, top: 24 });
  expect(tools(portrait, saved).position).toEqual({ x: 16, y: 746 });
});

it('preserves the relative position through rotation and keyboard resize, including a collapsed stage', () => {
  const center = tools().save({ x: 388, y: 170 });
  expect(center).toEqual({ x: 0.5, y: 0.5 });
  const rotated = tools(portrait, center);
  expect(rotated.position).toEqual({ x: 173, y: 385 });
  expect(rotated.menuStyle).toMatchObject({ top: 437, width: 220 });
  const keyboard = tools({ width: 820, height: 44 }, center);
  expect(keyboard.position.y).toBe(0);
  expect(keyboard.save(keyboard.position)).toEqual(center);
  expect(tools(landscape, center).position).toEqual({ x: 388, y: 170 });
});

it('keeps the entire strip on screen after dragging to corners, edges and the middle', () => {
  for (const size of [landscape, portrait, { width: 320, height: 500 }, { width: 640, height: 260 }]) {
    for (const x of [0, 0.2, 0.5, 0.9, 1]) for (const y of [0, 0.5, 1]) {
      const { menuStyle: menu, position: ball } = tools(size, { x, y });
      expect(menu.left).toBeGreaterThanOrEqual(safe.left);
      expect(menu.left + menu.width).toBeLessThanOrEqual(size.width - safe.right);
      expect(menu.top).toBeGreaterThanOrEqual(safe.top);
      expect(menu.top + side).toBeLessThanOrEqual(size.height - safe.bottom);
      expect(menu.left >= ball.x + side || menu.left + menu.width <= ball.x ||
        menu.top >= ball.y + side || menu.top + side <= ball.y).toBe(true);
    }
  }
});

it('retains absolute placement and vertical menu layout for the browser fullscreen control', () => {
  const control = floatingControls(landscape, safe, { layout: 'menu', menuHeight: 150 });
  expect(control.menuStyle).toMatchObject({ left: 584, top: 76, width: 220 });
  expect(control.save({ x: 28, y: 65 })).toEqual({ x: 28, y: 65 });
});
