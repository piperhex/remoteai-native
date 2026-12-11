import { useMemo } from 'react';
import { isCurrentSession } from '../api/sessionStore';
import type { AuthSession } from '../types';
import { createNativeMailCache, mailboxOwner } from './localCache';

export function useNativeMailCache(session: AuthSession | null) {
  const owner = session && mailboxOwner(session);
  return useMemo(() => session && owner
    ? createNativeMailCache(session, () => isCurrentSession(session) && mailboxOwner(session) === owner) : undefined,
    [session, owner]);
}
