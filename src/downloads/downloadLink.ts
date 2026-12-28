import * as SecureStore from 'expo-secure-store';
import { downloadUrl } from '../../vendor/shared/downloads/downloadUrl';
import type { DownloadTask } from './types';

const key = (task: DownloadTask) => 'browser-download.' + task.id;
const sessionLinks = new WeakMap<DownloadTask, string>();

export function canCopyDownloadLink(task: DownloadTask) {
  return !!task.website && (!!task.website.savedLink || sessionLinks.has(task) || !!downloadUrl(task.website.url));
}

/** Keep signed URLs and user agents out of the completed download index. */
export async function saveDownloadLink(task: DownloadTask, value: string | undefined) {
  const link = downloadUrl(value);
  if (!link || task.status !== 'completed' || !task.website) return;
  try {
    await SecureStore.setItemAsync(key(task), JSON.stringify({ owner: task.source.owner, link }), {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    task.website.savedLink = true;
  } catch {
    // A device storage limit must not invalidate a successfully saved file.
    sessionLinks.set(task, link);
  }
}

export async function readDownloadLink(task: DownloadTask) {
  if (!task.website?.savedLink) return sessionLinks.get(task) ?? downloadUrl(task.website?.url);
  const raw = await SecureStore.getItemAsync(key(task));
  if (!raw) return;
  const entry = JSON.parse(raw) as { owner?: unknown; link?: unknown };
  if (entry.owner === task.source.owner) return downloadUrl(entry.link);
}

export async function removeDownloadLink(task: DownloadTask) {
  sessionLinks.delete(task);
  if (task.website?.savedLink) await SecureStore.deleteItemAsync(key(task));
}
