import { useRef, useState } from 'react';

export interface SelectionReference {
  readSelection: () => Promise<string>;
  quoteSelection: (text: string) => void;
}

export interface BrowserReferenceActions extends SelectionReference {
  page: () => void;
}

/** Bind the selected text and draft when the menu opens, before its controls can move focus. */
export function useMenuSelection() {
  const generation = useRef(0);
  const [selection, setSelection] = useState<{ text: string; quote?: () => void }>();
  const open = (source?: SelectionReference, selectedText?: string | Promise<string>) => {
    const request = ++generation.current;
    setSelection(undefined);
    const capture = (text: string) => {
      if (request === generation.current && text.trim()) {
        setSelection({ text, quote: source && (() => source.quoteSelection(text)) });
      }
    };
    if (typeof selectedText === 'string') capture(selectedText);
    else void (selectedText ?? source?.readSelection())?.then(capture).catch(() => {});
  };
  return { open, text: selection?.text ?? '', quote: selection?.quote };
}
