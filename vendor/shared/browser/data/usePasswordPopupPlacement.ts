import { useLayoutEffect, useRef } from 'react';
import type { PasswordFocus } from './passwordFocus';
import { useBrowserOwner } from '../overlays/BrowserOverlayProvider';

const EDGE = 8;
const FIELD_GAP = 5;
const MIN_WIDTH = 260;
const MAX_WIDTH = 380;

export function usePasswordPopupPlacement(tabId: string, focus: PasswordFocus, overlay: HTMLElement | null) {
  const container = useRef<HTMLDivElement>(null);
  const owner = useBrowserOwner();
  useLayoutEffect(() => {
    const popup = container.current;
    if (!popup) return;
    const view = owner.defaultView ?? window;
    const surface = owner.getElementById(`page-${tabId}`)?.querySelector('.pm-browser-surface');
    const place = () => {
      const { innerWidth, innerHeight } = view;
      const rect = surface?.getBoundingClientRect();
      const scale = rect ? rect.width / focus.viewport.width : 1;
      const left = (rect?.left ?? EDGE) + focus.bounds.x * scale;
      const fieldTop = (rect?.top ?? 0) + focus.bounds.y * scale;
      const fieldBottom = fieldTop + focus.bounds.height * scale;
      const fieldWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, focus.bounds.width * scale));
      popup.style.width = `${Math.min(fieldWidth, innerWidth - 2 * EDGE)}px`;
      const below = Math.max(0, innerHeight - EDGE - fieldBottom - FIELD_GAP);
      const above = Math.max(0, fieldTop - FIELD_GAP - EDGE);
      // Measure the list and footer before constraining them to either side of the field.
      popup.style.maxHeight = '';
      const upwards = popup.offsetHeight > below && above > below;
      popup.style.left = `${Math.max(EDGE, Math.min(left, innerWidth - popup.offsetWidth - EDGE))}px`;
      popup.style.top = upwards ? 'auto' : `${Math.max(EDGE, fieldBottom + FIELD_GAP)}px`;
      popup.style.bottom = upwards ? `${Math.max(EDGE, innerHeight - fieldTop + FIELD_GAP)}px` : 'auto';
      popup.style.maxHeight = `${Math.min(innerHeight - 2 * EDGE, upwards ? above : below)}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    if (popup.firstElementChild) observer.observe(popup.firstElementChild);
    if (surface) observer.observe(surface);
    view.addEventListener('resize', place);
    return () => { observer.disconnect(); view.removeEventListener('resize', place); };
  }, [tabId, focus, overlay, owner]);
  return container;
}
