import { useEffect, useMemo } from 'react';
import { Platform } from 'react-native';
import * as Files from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import Storage from 'expo-sqlite/kv-store';
import { utf8ToBytes } from '@noble/hashes/utils';
import { fromByteArray, toByteArray } from 'base64-js';
import { MapLibrary, catalogPath } from '../../vendor/shared/mind-map/library';
import { digest, bindMapAssets } from '../../vendor/shared/mind-map/transfer';
import { hashPattern, type MapAssets, type MapReply } from '../../vendor/shared/mind-map/model';
import type { LoungeAttachmentManager } from '../../vendor/shared/lounge/attachmentManager';
import { adminRequest } from '../api/client';
import { t } from '../i18n';
import type { AuthSession } from '../types';
import { nativeMapThumbnail } from './nativeMapThumbnail';

export function nativeMapPath(scope: string, hash: string) {
  if (!hashPattern.test(hash)) throw new Error('client.mindMap.invalid');
  return Files.documentDirectory + 'mind-map-' + digest(utf8ToBytes(scope)) + '-' + hash;
}
function nativeAssets(scope: string): MapAssets {
  const path = (hash: string) => nativeMapPath(scope, hash);
  const thumbnail = (hash: string) => path(hash) + '.thumbnail';
  const encoding = Files.EncodingType.Base64;
  const has = async (hash: string) => (await Files.getInfoAsync(path(hash))).exists;
  return { has,
    thumbnails: {
      create: hash => nativeMapThumbnail(path(hash)),
      read: async hash => (await Files.getInfoAsync(thumbnail(hash))).exists
        ? Files.readAsStringAsync(thumbnail(hash)) : undefined,
      write: (hash, url) => Files.writeAsStringAsync(thumbnail(hash), url),
    },
    read: async hash => await has(hash)
      ? toByteArray(await Files.readAsStringAsync(path(hash), { encoding })) : undefined,
    write: async (hash, bytes) => {
      if (await has(hash)) return;
      const tmp = path(hash) + '-' + randomUUID();
      try {
        await Files.writeAsStringAsync(tmp, fromByteArray(bytes), { encoding });
        await Files.moveAsync({ from: tmp, to: path(hash) });
      } finally { await Files.deleteAsync(tmp, { idempotent: true }); }
    } };
}
export function useNativeMap(session: AuthSession | null, peers: LoungeAttachmentManager) {
  const controller = useMemo(() => {
    if (!session) return;
    const scope = JSON.stringify([session.baseUrl,session.email]);
    const key = 'remoteai.mind-map.device';
    const device = Storage.getItemSync(key) || Platform.OS + '-' + randomUUID().slice(0,12);
    Storage.setItemSync(key, device);
    return new MapLibrary({ scope, peers, device, root: t('client.mindMap.root'), assets: nativeAssets(scope),
      newId: randomUUID, keys: () => Storage.getAllKeysSync(), remove: key => Storage.removeItemSync(key),
      read: key => Storage.getItemSync(key), write: (key,text) => Storage.setItemSync(key,text),
      loadLimits: signal => adminRequest<unknown>(session, '/sync/mind-map/limits', { signal }),
      listFiles: () => adminRequest<unknown>(session, catalogPath),
      putTree: tree => adminRequest<unknown>(session, catalogPath + '/tree', {
        method: 'PUT', body: JSON.stringify(tree),
      }),
      exchange: ({ fileId, ...input }) => adminRequest<MapReply>(session,
        fileId ? catalogPath + '/' + fileId : '/sync/mind-map', { method:'PUT', body:JSON.stringify(input) }) });
  }, [session, peers]);
  useEffect(() => controller?.connect(), [controller]);
  useEffect(() => controller && bindMapAssets(peers, controller.options.assets), [controller, peers]);
  return controller;
}
