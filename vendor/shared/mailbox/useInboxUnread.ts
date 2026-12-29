import { useSyncExternalStore } from 'react';
import type { InboxUnread } from './inboxUnread';

const empty = () => 0;
const unsubscribe = () => () => {};

export function useInboxUnread(inbox: InboxUnread | undefined) {
  return useSyncExternalStore(inbox?.subscribe ?? unsubscribe, inbox?.snapshot ?? empty);
}
