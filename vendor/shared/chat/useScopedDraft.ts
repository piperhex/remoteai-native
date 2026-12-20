import { createContext, useContext, useRef, useState, type Dispatch, type SetStateAction } from 'react';

export const DraftSession = createContext<object | null>(null);

/** Declare one typed field per composer feature. Sessions disappear with their account and host. */
export function draftField<T>(initial: () => T) {
  const sessions = new WeakMap<object, Map<string | null, { value: T }>>();
  return (owner: object) => {
    let entries = sessions.get(owner);
    if (!entries) {
      entries = new Map();
      sessions.set(owner, entries);
    }
    return { entries, initial };
  };
}

/** Keep edits with their conversation, including callbacks that finish after a switch. */
export function useScopedDraft<T>(scope: string | null, field: ReturnType<typeof draftField<T>>, creating = false) {
  const local = useRef({});
  const { entries, initial } = field(useContext(DraftSession) ?? local.current);
  const previous = useRef(scope);
  const [, refresh] = useState(0);
  if (previous.current !== scope) {
    const pending = entries.get(previous.current);
    if (previous.current === null && creating && pending) {
      entries.set(scope, pending);
      entries.delete(null);
    }
    previous.current = scope;
  }
  let entry = entries.get(scope);
  if (!entry) {
    entry = { value: initial() };
    entries.set(scope, entry);
  }
  const current = entry;
  const setValue: Dispatch<SetStateAction<T>> = change => {
    current.value = typeof change === 'function'
      ? (change as (value: T) => T)(current.value) : change;
    refresh(revision => revision + 1);
  };
  return [entry.value, setValue] as const;
}
