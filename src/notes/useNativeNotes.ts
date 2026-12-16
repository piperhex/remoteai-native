import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import Storage from 'expo-sqlite/kv-store';
import { randomUUID } from 'expo-crypto';
import { NoteLibrary } from '../../vendor/shared/notes/library';
import { directoryPath, type NoteOptions, type NoteRecord, type NoteStore } from '../../vendor/shared/notes/model';
import { notePreferences } from '../../vendor/shared/notes/preferences';
import { adminRequest } from '../api/client';
import type { AuthSession } from '../types';

const preferences = notePreferences({
  getItem: key => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
  removeItem: key => Storage.removeItemSync(key),
});

function localNotes(scope: string): NoteStore {
  const prefix = 'remoteai.notes.v1:' + scope + ':';
  return {
    async list() {
      const keys = (await Storage.getAllKeys()).filter(key => key.startsWith(prefix));
      const values = await Storage.multiGet(keys);
      return values.flatMap(([, value]) => value ? [JSON.parse(value) as NoteRecord] : []);
    },
    async read(id) {
      const value = await Storage.getItem(prefix + id);
      return value ? JSON.parse(value) as NoteRecord : undefined;
    },
    write: records => Storage.multiSet(records.map(row => [prefix + row.id, JSON.stringify(row)])),
  };
}

export function useNativeNotes(session: AuthSession | null, peers: NoteOptions['peers']) {
  const current = useRef(session);
  current.current = session;
  const scope = session ? JSON.stringify([session.baseUrl, session.profile?.id || session.email]) : '';
  const library = useMemo(() => {
    if (!scope) return;
    async function request(path: string, init?: RequestInit) {
      const user = current.current;
      if (!user || scope !== JSON.stringify([user.baseUrl, user.profile?.id || user.email])) {
        throw new Error('client.notes.offline');
      }
      return adminRequest<unknown>(user, path, init);
    }
    return new NoteLibrary({ scope, peers, preferences, store: localNotes(scope), newId: randomUUID,
      directory: {
        list: () => request(directoryPath),
        put: (id, change) => request(directoryPath + '/' + id, { method: 'PUT', body: JSON.stringify(change) }),
      } });
  }, [scope, peers]);
  useEffect(() => library?.connect(), [library]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && library?.loaded) void library.refresh();
    });
    return () => subscription.remove();
  }, [library]);
  return library;
}
