import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import Storage from 'expo-sqlite/kv-store';
import { randomUUID } from 'expo-crypto';
import { BoardLibrary, boardsPath, type BoardBody, type BoardOptions } from '../vendor/shared/boards/library';
import { NoteLibrary } from '../vendor/shared/notes/library';
import { directoryPath, type NoteOptions, type NoteBody } from '../vendor/shared/notes/model';
import { notePreferences } from '../vendor/shared/notes/preferences';
import { adminRequest } from './api/client';
import { nativeReplicaStore } from './discovery/nativeReplicaStore';
import type { AuthSession } from './types';

const preferences = notePreferences({
  getItem: key => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
  removeItem: key => Storage.removeItemSync(key),
});

export function useNativeLibraries(session: AuthSession | null, peers: NoteOptions['peers'] & BoardOptions['peers']) {
  const current = useRef(session);
  current.current = session;
  const scope = session ? JSON.stringify([session.baseUrl, session.profile?.id || session.email]) : '';
  const libraries = useMemo(() => {
    if (!scope) return {};
    async function request(path: string, init?: RequestInit) {
      const user = current.current;
      if (!user || scope !== JSON.stringify([user.baseUrl, user.profile?.id || user.email])) {
        throw new Error('inactive-account');
      }
      return adminRequest<unknown>(user, path, init);
    }
    const directory = (base: string): NonNullable<NoteOptions['directory']> => ({
      list: () => request(base, { cache: 'no-store' }),
      put: (id, change) => request(base + '/' + id, { method: 'PUT', body: JSON.stringify(change) }),
      putTree: base === directoryPath
        ? tree => request(base + '/tree', { method: 'PUT', body: JSON.stringify(tree) }) : undefined,
    });
    const options = { scope, peers, newId: randomUUID };
    return {
      notes: new NoteLibrary({ ...options, preferences, store: nativeReplicaStore<NoteBody>(Storage, 'notes', scope),
        directory: directory(directoryPath) }),
      boards: new BoardLibrary({ ...options, store: nativeReplicaStore<BoardBody>(Storage, 'boards', scope),
        directory: directory(boardsPath) }),
    };
  }, [scope, peers]);
  useEffect(() => libraries.notes?.connect(), [libraries]);
  useEffect(() => libraries.boards?.connect(), [libraries]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      if (libraries.notes?.loaded) void libraries.notes.refresh();
      if (libraries.boards?.loaded) void libraries.boards.refresh();
    });
    return () => subscription.remove();
  }, [libraries]);
  return libraries;
}
