import type { TotpDraft, TotpEntry } from '../../vendor/shared/totp/accountBinding';
export type { TotpAlgorithm, TotpDraft, TotpEntry } from '../../vendor/shared/totp/accountBinding';

export interface TotpTombstone {
  id: string;
  deletedAt: string;
}

export interface TotpVault {
  entries: TotpEntry[];
  tombstones: TotpTombstone[];
  modifiedAt: string;
}

export type TotpCloudRefreshResult = 'updated' | 'current' | 'empty';

export interface TotpManagerState {
  addEntry: (draft: TotpDraft) => void;
  cloudSyncEnabled: boolean;
  deleteEntry: (id: string) => void;
  entries: TotpEntry[];
  initialized: boolean;
  refreshCloud: () => Promise<TotpCloudRefreshResult>;
  setCloudSyncEnabled: (enabled: boolean) => Promise<void>;
  syncing: boolean;
  updateEntry: (id: string, draft: TotpDraft) => void;
}
