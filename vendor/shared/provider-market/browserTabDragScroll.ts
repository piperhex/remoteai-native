const EDGE = 32;
const SPEED = 600;

export function scrollDraggedTabs(strip: HTMLElement, pointerX: number, elapsed: number) {
  const bounds = strip.getBoundingClientRect();
  const direction = pointerX < bounds.left + EDGE ? -1 : pointerX > bounds.right - EDGE ? 1 : 0;
  strip.scrollLeft += direction * SPEED * Math.min(elapsed, 32) / 1000;
}
