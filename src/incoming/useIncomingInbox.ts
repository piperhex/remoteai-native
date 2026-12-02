import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, NativeModules, Platform } from 'react-native';
import * as Files from 'expo-file-system';
import type { IncomingBatch, IncomingFile } from './files';
import { Toast } from '../components/AppToast';
import { t } from '../i18n';

const root = Files.cacheDirectory + 'incoming-share/';
const manifest = 'files.json';
const batchId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
// The lounge can serve outgoing files only while its in-memory attachment source exists.
const serving = new Set<string>();

async function readBatch(id: string): Promise<IncomingBatch | undefined> {
  const path = root + id + '/';
  if (serving.has(id)) return;
  if (!(await Files.getInfoAsync(path + manifest)).exists) {
    await Files.deleteAsync(path, { idempotent: true });
    return;
  }
  const entries: Omit<IncomingFile, 'uri'>[] = JSON.parse(await Files.readAsStringAsync(path + manifest));
  return { id, files: entries.map((file, index) => ({ ...file, uri: path + index })) };
}

export function useIncomingInbox() {
  const [batch, setBatch] = useState<IncomingBatch>();
  const current = useRef<IncomingBatch | undefined>(undefined);
  const consumed = useRef(new Set<string>());
  const scan = useRef<Promise<void> | undefined>(undefined);
  const dirty = useRef(false);
  const mounted = useRef(false);
  const refresh = useCallback(() => {
    dirty.current = true;
    if (scan.current || current.current) return;
    scan.current = (async () => {
      while (dirty.current && mounted.current && !current.current) {
        dirty.current = false;
        if (Platform.OS === 'ios') await NativeModules.IncomingShareInbox?.collect();
        if (!(await Files.getInfoAsync(root)).exists) continue;
        for (const id of await Files.readDirectoryAsync(root)) {
          if (!batchId.test(id) || consumed.current.has(id)) continue;
          const next = await readBatch(id);
          if (next && mounted.current) { current.current = next; setBatch(next); break; }
        }
      }
    })().catch(() => { if (mounted.current) Toast.fail(t('client.chat.couldNotAddTheFilePleaseChooseItAgain')); })
      .finally(() => { scan.current = undefined; });
  }, []);
  useEffect(() => {
    mounted.current = true;
    const app = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    const links = Linking.addEventListener('url', refresh);
    refresh();
    return () => { mounted.current = false; links.remove(); app.remove(); };
  }, [refresh]);
  const finish = useCallback((id: string, retainFiles = false) => {
    if (current.current?.id !== id) return;
    consumed.current.add(id);
    if (retainFiles) serving.add(id);
    current.current = undefined;
    setBatch(undefined);
    // Direct downloads read the original bytes in chunks after the message is delivered.
    const target = root + id + '/' + (retainFiles ? manifest : '');
    void Files.deleteAsync(target, { idempotent: true }).catch(() => {
      if (mounted.current) Toast.fail(t('client.mobile.somethingWentWrongTryAgainLater'));
    }).finally(refresh);
  }, [refresh]);
  return { batch, finish };
}
