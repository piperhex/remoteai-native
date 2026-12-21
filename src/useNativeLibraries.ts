import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import Storage from 'expo-sqlite/kv-store';
import { randomUUID } from 'expo-crypto';
import { BoardLibrary, boardsPath, type BoardBody, type BoardOptions } from '../vendor/shared/boards/library';
import { NoteLibrary } from '../vendor/shared/notes/library';
import { directoryPath, type NoteOptions, type NoteBody } from '../vendor/shared/notes/model';
import { folderPreferences, type PreferenceStorage } from '../vendor/shared/library/preferences';
import { notePreferences } from '../vendor/shared/notes/preferences';
import { createWorkbookLibrary } from '../vendor/shared/workbooks/library';
import { recentScope } from '../vendor/shared/workbooks/recent';
import { workbooksPath } from '../vendor/shared/workbooks/sync';
import type { WorkbookPeers } from '../vendor/shared/workbooks/transfer';
import { nativeWorkbookDatabase } from './workbooks/database';
import { nativeWorkbookFiles } from './workbooks/storage';
import { downloadOwner } from './downloads/manager';
import { adminRequest } from './api/client';
import { nativeReplicaStore } from './discovery/nativeReplicaStore';
import type { AuthSession } from './types';

const storage: PreferenceStorage = {
  getItem: key => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
  removeItem: key => Storage.removeItemSync(key),
};
const preferences = notePreferences(storage);

export function useNativeLibraries(session: AuthSession | null,
  peers: NoteOptions['peers'] & BoardOptions['peers'] & WorkbookPeers) {
  const current = useRef(session);
  current.current = session;
  const scope = session ? JSON.stringify([session.baseUrl, session.profile?.id || session.email]) : '';
  const owner = session ? downloadOwner(session) : '';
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
      putTree: tree => request(base + '/tree', { method: 'PUT', body: JSON.stringify(tree) }),
    });
    const options = { scope, peers, newId: randomUUID };
    return {
      workbooks: createWorkbookLibrary({ peers, randomId: randomUUID, db: nativeWorkbookDatabase(scope),
        recentDb: nativeWorkbookDatabase(recentScope(scope)),
        scope, preferences: folderPreferences('workbooks', storage),
        files: nativeWorkbookFiles(owner), directory: directory(workbooksPath) }),
      notes: new NoteLibrary({ ...options, preferences, store: nativeReplicaStore<NoteBody>(Storage, 'notes', scope),
        directory: directory(directoryPath) }),
      boards: new BoardLibrary({ ...options, store: nativeReplicaStore<BoardBody>(Storage, 'boards', scope),
        preferences: folderPreferences('boards', storage), directory: directory(boardsPath) }),
    };
  }, [scope, peers, owner]);
  useEffect(() => libraries.workbooks?.connect(), [libraries]);
  useEffect(() => libraries.notes?.connect(), [libraries]);
  useEffect(() => libraries.boards?.connect(), [libraries]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      if (libraries.notes?.loaded) void libraries.notes.refresh();
      if (libraries.workbooks?.loaded) void libraries.workbooks.refresh();
      if (libraries.boards?.loaded) void libraries.boards.refresh();
    });
    return () => subscription.remove();
  }, [libraries]);
  return libraries;
}
