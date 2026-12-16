import { mapExportId } from '../downloads/exportSource';
import type { ExportFile } from './editorFiles';
import { checkMapFile, mapFilePattern } from './rmind';

export function mapExportSource(owner: string, name: string, text: (key: string) => string) {
  return {
    owner, deviceId: mapExportId, deviceName: text('client.mindMap.title'), scope: 'computer' as const, path: name,
  };
}

interface MapDownload {
  source: { deviceId: string };
  name: string;
  size: number;
  mimeType?: string;
}

export function isMapExport(task: MapDownload) {
  return task.source.deviceId === mapExportId;
}

export function isMapDownload(task: MapDownload) {
  return isMapExport(task) && mapFilePattern.test(task.name);
}

export type MapDownloadReader = (signal: AbortSignal) => Promise<ExportFile>;
export type OpenMapDownload = (read: MapDownloadReader) => void;

/** The host selects a managed file. The sandbox never receives task identifiers or storage paths. */
export function mapDownloadReader(
  task: MapDownload, load: (signal: AbortSignal) => Promise<Uint8Array>,
): MapDownloadReader {
  return async signal => {
    if (!isMapDownload(task)) throw new Error('client.mindMap.mapFileType');
    checkMapFile(task.name, task.size);
    const bytes = await load(signal).catch(() => { throw new Error('client.mindMap.fileError'); });
    if (bytes.length !== task.size) throw new Error('client.mindMap.fileError');
    return { bytes, name: task.name, mime: task.mimeType ?? '' };
  };
}

export function exportErrorKey(error: unknown) {
  return error instanceof Error && error.message === 'client.downloads.browser.limit' ? 'downloadsFull' : 'fileError';
}
