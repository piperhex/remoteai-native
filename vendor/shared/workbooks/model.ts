import type { FolderNotice } from '../library/folders';
import { portableFilename } from '../downloads/portableFilename';
import { workbookExportId } from '../downloads/exportSource';
import { displayText as t } from '../localization/messages';
import type { ReplicaChange, ReplicaEntry } from '../replicas/model';

export const workbookMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const maxWorkbookMiB = 50;
export const maxWorkbookBytes = maxWorkbookMiB * 1024 * 1024;
export const maxNameLength = 120;

export type WorkbookIssue = FolderNotice | 'loadFailed' | 'importFailed' | 'fileType' | 'tooLarge' | 'saveFailed'
  | 'exportFailed' | 'blocked' | 'changed' | 'conflict' | 'missing' | 'invalid';

/** The local edit counter is independent of the account revision. An acknowledgement
 * must never invalidate an open editor or make its next snapshot conflict with itself. */
export interface WorkbookSyncState {
  remote?: ReplicaEntry;
  local?: { salt: string; key?: string };
  pending?: 'save' | 'rename' | 'delete';
  outgoing?: ReplicaChange;
}

export interface WorkbookInfo {
  id: string;
  name: string;
  updated: number;
  version: number;
  sheet: number;
  sync?: WorkbookSyncState;
}
export interface WorkbookData { info: WorkbookInfo; bytes: Uint8Array }
export interface WorkbookStore {
  list(): Promise<WorkbookInfo[]>;
  read(id: string): Promise<WorkbookData | undefined>;
  /** Both mutations check the previous version in the same transaction as the change. */
  write(info: WorkbookInfo, bytes?: Uint8Array): Promise<boolean>;
  remove(info: WorkbookInfo): Promise<boolean>;
  removeBatch(rows: WorkbookInfo[]): Promise<boolean>;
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
  const name = input.trim().replace(/\.xlsx$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f-\u009f]/g, '_');
  return Array.from(name).slice(0, maxNameLength).join('').replace(/[.\s]+$/, '');
}

export function copyName(name: string) {
  const space = maxNameLength - Array.from(t('client.workbooks.copy', { name: '' })).length;
  return t('client.workbooks.copy', { name: Array.from(name).slice(0, space).join('') });
}

export function outdated({ sync }: WorkbookInfo) {
  return !!sync?.local && !!sync.remote && sync.pending !== 'save' && sync.local.key !== sync.remote.versionKey;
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
