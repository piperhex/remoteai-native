import { useLayoutEffect, useRef, type MouseEvent } from 'react';

function showAddressStart(input: HTMLInputElement | null) {
  if (!input || input.ownerDocument.activeElement === input) return;
  // WebKit refocuses an editable input when its selection is reset, reopening history over the bookmarks.
  if (input.selectionStart !== 0 || input.selectionEnd !== 0) {
    const readOnly = input.readOnly;
    input.readOnly = true;
    try { input.setSelectionRange(0, 0); }
    finally { input.readOnly = readOnly; }
  }
  input.scrollLeft = 0;
}

/** Keep the origin visible outside editing, including after redirects and tab changes. */
export function useBrowserAddressInput(address: string) {
  const ref = useRef<HTMLInputElement>(null);
  const initialClick = useRef(false);
  useLayoutEffect(() => { showAddressStart(ref.current); }, [address]);
  const onMouseDown = ({ currentTarget, button }: MouseEvent<HTMLInputElement>) => {
    initialClick.current = button === 0 && currentTarget.ownerDocument.activeElement !== currentTarget;
  };
  const onMouseUp = (event: MouseEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    // WebKit collapses the focus selection on mouseup. Leave drag selections and subsequent clicks alone.
    if (initialClick.current && input.selectionStart === 0 && input.selectionEnd === input.value.length) {
      event.preventDefault();
    }
    initialClick.current = false;
  };
  return { ref, onMouseDown, onMouseUp,
    onFocus: () => ref.current?.select(), onBlur: () => showAddressStart(ref.current) };
}
