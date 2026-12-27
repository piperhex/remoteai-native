import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useBrowserData } from './data/context';
import { addressSuggestions } from './addressSuggestions';

export function useAddressSuggestions(options: {
  address: string; context: string; active: boolean; change: (value: string) => void; choose: (url: string) => void;
}) {
  const { entries } = useBrowserData();
  const [editing, setEditing] = useState(false), [composing, setComposing] = useState(false);
  const [originalInput, setOriginalInput] = useState<string>();
  const query = originalInput ?? options.address;
  const suggestions = useMemo(() => addressSuggestions(entries, query), [entries, query]);
  const open = options.active && editing && !composing && suggestions.length > 0;
  const index = open && originalInput !== undefined
    ? suggestions.findIndex(entry => entry.url === options.address) : -1;
  const close = useCallback(() => { setEditing(false); setOriginalInput(undefined); setComposing(false); }, []);
  const select = (url: string) => { close(); options.choose(url); };
  const edit = () => { setEditing(true); setOriginalInput(undefined); };
  useEffect(() => { setEditing(false); setOriginalInput(undefined); }, [options.context, options.active]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (composing || event.nativeEvent.isComposing || event.keyCode === 229) {
      if (event.key === 'Enter') event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault(); event.stopPropagation();
      if (originalInput !== undefined) options.change(originalInput);
      close(); return;
    }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length) {
      event.preventDefault(); setEditing(true);
      const next = event.key === 'ArrowDown' ? index + 1 : (index < 0 ? suggestions.length : index) - 1;
      setOriginalInput(query);
      options.change(suggestions[(next + suggestions.length) % suggestions.length].url);
    }
    if (event.key === 'Enter' && index >= 0) {
      event.preventDefault(); select(suggestions[index].url);
    }
  };
  return { suggestions, open, index, edit, close, select, onKeyDown,
    onCompositionStart: () => { setComposing(true); setOriginalInput(undefined); },
    onCompositionEnd: () => setComposing(false) };
}
