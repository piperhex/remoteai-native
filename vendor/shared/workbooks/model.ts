import { portableFilename } from '../downloads/portableFilename';
import { workbookExportId } from '../downloads/exportSource';
import { displayText as t } from '../localization/messages';

export const workbookMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const maxWorkbookMiB = 50;
export const maxWorkbookBytes = maxWorkbookMiB * 1024 * 1024;
export const maxNameLength = 120;

export type WorkbookIssue = 'loadFailed' | 'importFailed' | 'fileType' | 'tooLarge' | 'saveFailed'
  | 'exportFailed' | 'blocked' | 'changed' | 'conflict';

export interface WorkbookInfo {
  id: string;
  name: string;
  updated: number;
  version: number;
  sheet: number;
}
export interface WorkbookData { info: WorkbookInfo; bytes: Uint8Array }
export interface WorkbookStore {
  list(): Promise<WorkbookInfo[]>;
  read(id: string): Promise<WorkbookData | undefined>;
  /** Both mutations check the previous version in the same transaction as the change. */
  write(info: WorkbookInfo, bytes?: Uint8Array): Promise<boolean>;
  remove(info: WorkbookInfo): Promise<boolean>;
}

export interface PickedWorkbook {
  name: string;
  size: number;
  read(): Promise<Uint8Array>;
}
export interface WorkbookFiles {
  pick(): Promise<PickedWorkbook | undefined>;
  save(name: string, bytes: Uint8Array): Promise<void | 'direct' | 'cancelled'>;
}

export function workbookName(input: string) {
  return input.trim().replace(/\.xlsx$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .slice(0, maxNameLength).replace(/[.\s]+$/, '');
}

export function exportName(name: string) {
  return portableFilename(name + '.xlsx');
}

export function workbookExport(owner: string, path: string) {
  return { owner, deviceId: workbookExportId, deviceName: t('client.workbooks.title'),
    scope: 'computer' as const, path };
}

export function checkFile(file: PickedWorkbook) {
  if (!/\.xlsx$/i.test(file.name) || !workbookName(file.name)) return 'fileType';
  if (file.size > maxWorkbookBytes) return 'tooLarge';
  if (!Number.isSafeInteger(file.size) || file.size < 4) return 'importFailed';
}

export function isPackage(bytes: Uint8Array) {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
}
