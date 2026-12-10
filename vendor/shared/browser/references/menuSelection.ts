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
  const [quote, setQuote] = useState<() => void>();
  const open = (source?: SelectionReference, selectedText?: string) => {
    const request = ++generation.current;
    setQuote(undefined);
    if (!source) return;
    const capture = (text: string) => {
      if (request === generation.current && text.trim()) setQuote(() => () => source.quoteSelection(text));
    };
    if (selectedText !== undefined) capture(selectedText);
    else void source.readSelection().then(capture).catch(() => {});
  };
  return { open, quote };
}
