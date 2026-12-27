import { useEffect, useRef, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { IMAGE_TAP_DISTANCE, IMAGE_TAP_DURATION_MS, PINCH_CLOSE_COOLDOWN_MS, type Point } from './imageTransform';

const CLICK_TOLERANCE = 5;
const position = (event: MouseEvent): Point => ({ x: event.clientX, y: event.clientY });

function containsImagePoint(image: HTMLImageElement | null | undefined, point: Point) {
  if (!image?.naturalWidth || !image.naturalHeight) return false;
  const bounds = image.getBoundingClientRect();
  const inverse = new DOMMatrixReadOnly(getComputedStyle(image).transform).inverse();
  const x = point.x - bounds.x - bounds.width / 2;
  const y = point.y - bounds.y - bounds.height / 2;
  const fit = Math.min(image.clientWidth / image.naturalWidth, image.clientHeight / image.naturalHeight);
  // The <img> fills the stage in chat previews. Only its contained, transformed pixels count as the image.
  return Math.abs(inverse.a * x + inverse.c * y) <= image.naturalWidth * fit / 2
    && Math.abs(inverse.b * x + inverse.d * y) <= image.naturalHeight * fit / 2;
}

/** Dismiss on a background click while keeping captured drags, pinches and image clicks intact. */
export function useImageBackdropDismiss(stage: RefObject<HTMLDivElement>, close: () => void, tapToClose = false) {
  const pressed = useRef<Point>();
  const released = useRef<Point>();
  const touch = useRef({ started: 0, pinched: false, blockedUntil: 0 });
  const tolerance = tapToClose ? IMAGE_TAP_DISTANCE : CLICK_TOLERANCE;
  const moved = (start: Point, end: Point) => Math.hypot(end.x - start.x, end.y - start.y) > tolerance;
  const onImage = (point: Point) => !tapToClose && containsImagePoint(stage.current?.querySelector('img'), point);
  const cancel = () => { pressed.current = undefined; released.current = undefined; };

  useEffect(() => {
    const element = stage.current;
    if (!element || !tapToClose) return;
    // WebKit and post-download taps may not generate a click. Consume the touch before removing the overlay.
    const finish = (event: TouchEvent) => {
      if (!released.current || event.touches.length) return;
      released.current = undefined;
      if (event.cancelable) event.preventDefault();
      close();
    };
    element.addEventListener('touchend', finish, { passive: false });
    return () => element.removeEventListener('touchend', finish);
  }, [close, stage, tapToClose]);

  return {
    onPointerDownCapture: (event: PointerEvent<HTMLDivElement>) => {
      cancel();
      if (tapToClose && event.pointerType === 'touch') {
        touch.current.pinched = !event.isPrimary;
        touch.current.started = event.timeStamp;
        if (event.timeStamp < touch.current.blockedUntil) return;
      }
      if (event.button === 0 && event.isPrimary && !onImage(position(event))) pressed.current = position(event);
    },
    onPointerMoveCapture: (event: PointerEvent<HTMLDivElement>) => {
      if (pressed.current && moved(pressed.current, position(event))) pressed.current = undefined;
    },
    onPointerUpCapture: (event: PointerEvent<HTMLDivElement>) => {
      if (tapToClose && event.pointerType === 'touch') {
        if (touch.current.pinched) touch.current.blockedUntil = event.timeStamp + PINCH_CLOSE_COOLDOWN_MS;
        if (event.timeStamp - touch.current.started > IMAGE_TAP_DURATION_MS) return cancel();
      }
      released.current = pressed.current && !moved(pressed.current, position(event)) ? pressed.current : undefined;
      pressed.current = undefined;
    },
    onPointerCancelCapture: cancel,
    onLostPointerCaptureCapture: () => { pressed.current = undefined; },
    onContextMenuCapture: cancel,
    onClick: (event: MouseEvent<HTMLDivElement>) => {
      const start = released.current;
      cancel();
      if (tapToClose && event.detail === 0) return close();
      if (!start || moved(start, position(event)) || onImage(position(event))) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    },
  };
}
