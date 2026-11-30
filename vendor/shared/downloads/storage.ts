import * as browser from './browserStorage';
import { downloadBackend } from './backend';
import type { DownloadTask } from './types';
export { complete, result, openDownloadDatabase } from './browserStorage';
export const listDownloads = () => downloadBackend()?.list() ?? browser.listDownloads();
export const storeDownload = (task: DownloadTask) => downloadBackend()?.store(task) ?? browser.storeDownload(task);
export const resetDownload = (task: DownloadTask) => downloadBackend()?.reset(task) ?? browser.resetDownload(task);
export const deleteDownload = (id: string) => downloadBackend()?.remove(id) ?? browser.deleteDownload(id);
export const storeChunk = (task: DownloadTask, offset: number, data: string | Blob) =>
  downloadBackend()?.write(task, offset, data) ?? browser.storeChunk(task, offset, data);
// Native open/save never read file contents into the WebView.
export function readStoredBlock(id: string, offset: number): Promise<Blob | undefined> {
  if (downloadBackend()) throw new Error('Native downloads must be opened by their backend');
  return browser.readStoredBlock(id, offset);
}
export function downloadContent(task: DownloadTask): Promise<Blob> {
  if (downloadBackend()) throw new Error('Native downloads must be opened by their backend');
  return browser.downloadContent(task);
}
