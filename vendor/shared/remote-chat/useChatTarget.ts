import { useState } from 'react';
import type { ChatComputer } from './devices';
import { DraftScopes } from './client/draftScopes';

export interface ChatTarget {
  selected?: boolean;
  phone?: ChatComputer;
  drafts?: DraftScopes;
}

/** Switching hosts must not change a background connection's phone. */
export function useRetainedPhone(selected: boolean, phone?: ChatComputer) {
  const [last, setLast] = useState(selected ? phone : undefined);
  if (selected && last?.deviceId !== phone?.deviceId) setLast(phone);
  return selected ? phone : last;
}

/** The parent is keyed by account and operator. Keep edits, without retaining a connection for every phone. */
export function useChatTarget(selected: boolean, target?: ChatComputer) {
  const phone = useRetainedPhone(selected, target);
  const [sessions] = useState(() => new Map<string, DraftScopes>());
  const key = phone?.deviceId ?? '';
  let drafts = sessions.get(key);
  if (!drafts) {
    drafts = new DraftScopes();
    sessions.set(key, drafts);
  }
  return { selected, phone, drafts };
}
