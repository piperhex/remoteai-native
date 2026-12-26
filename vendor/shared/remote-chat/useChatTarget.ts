import { useContext, useLayoutEffect, useState } from 'react';
import type { ChatComputer } from './devices';
import { ChatConnections } from './deviceConnections';
import { DraftScopes } from './client/draftScopes';

export interface ChatTarget {
  selected?: boolean;
  phone?: ChatComputer;
  drafts?: DraftScopes;
  /** The host keeps one conversation subscription per connection. Do not reuse the main view. */
  documentChat?: boolean;
}

/** Switching hosts must not change a background connection's phone. */
export function useRetainedPhone(selected: boolean, phone?: ChatComputer) {
  const [last, setLast] = useState(selected ? phone : undefined);
  if (selected && last?.deviceId !== phone?.deviceId) setLast(phone);
  return { phone: selected ? phone : last, clearPhone: () => setLast(undefined) };
}

/** The parent is keyed by account and operator. Keep edits, without retaining a connection for every phone. */
export function useChatTarget(selected: boolean, target?: ChatComputer, hostId?: string) {
  const { phone, clearPhone } = useRetainedPhone(selected, target);
  const links = useContext(ChatConnections);
  const [sessions] = useState(() => (hostId && links?.drafts.get(hostId)) || new Map<string, DraftScopes>());
  useLayoutEffect(() => {
    if (hostId) links?.drafts.set(hostId, sessions);
  }, [links, hostId, sessions]);
  const key = phone?.deviceId ?? '';
  let drafts = sessions.get(key);
  if (!drafts) {
    drafts = new DraftScopes();
    sessions.set(key, drafts);
  }
  return { selected, phone, drafts, clearPhone };
}
