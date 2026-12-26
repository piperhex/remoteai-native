import { setStringAsync } from 'expo-clipboard';
import type { SshApi } from '../../../vendor/shared/terminal/ssh';
import type { BrowserHost } from '../../../vendor/shared/project-browser/entryActions';
import { getSshProjectClient } from '../../../vendor/shared/terminal/sshProjectClient';
import { sshDownloadClient } from '../../../vendor/shared/terminal/sshDownloadClient';
import { nativeSshDownload } from './sshTransfers';

export function nativeSshProjectBrowser(api: SshApi, id: string) {
  const { client, download } = getSshProjectClient(api, id, nativeSshDownload);
  // The embedded preview requests bounded file reads through the same per-terminal client.
  client.transfer ??= sshDownloadClient(api, id);
  client.previewMode = api.previewMode;
  const host: BrowserHost = {
    copyPath: async path => { await setStringAsync(path); }, download, downloadDirectory: false,
    entryActions: ['createFile', 'createFolder', 'rename', 'move', 'delete'],
  };
  return { client, host };
}
