import type { DownloadClient } from '../remote-chat/downloads';
import type { ConnectionMode } from '../remote-chat/protocol';
import type { DownloadTask } from './types';

export interface DownloadTransfer {
  task: DownloadTask; client: DownloadClient; signal: AbortSignal;
  update: (task: DownloadTask) => void; mode?: () => ConnectionMode;
}

/** Native hosts own file bytes and verification; browser hosts retain their browser storage. */
export interface DownloadBackend {
  list(): Promise<DownloadTask[]>;
  store(task: DownloadTask): Promise<void>;
  reset(task: DownloadTask): Promise<void>;
  write(task: DownloadTask, offset: number, data: string | Blob): Promise<void>;
  remove(id: string): Promise<void>;
  transfer(options: DownloadTransfer): Promise<void>;
  save(task: DownloadTask): Promise<boolean>;
  icon?(id: string): Promise<string | null>;
  refresh?(active: string[]): Promise<DownloadSnapshot>;
  claim?(id: string): Promise<boolean>;
  release?(id: string): Promise<void>;
  pause?(id: string): Promise<void>;
}

export interface DownloadSnapshot {
  tasks: DownloadTask[];
  activeIds: string[];
  pauseIds: string[];
  /** Reported only for private host subscriptions, never an identifier of another client. */
  ownedIds?: string[];
}

let backend: DownloadBackend | undefined;
export const downloadBackend = () => backend;
export function installDownloadBackend(value: DownloadBackend) { backend = value; }
