export interface PresentationInfo {
  id: string;
  name: string;
  version: number;
  updated: number;
  /** Zero denotes the editor's built-in blank deck, never an empty imported file. */
  size: number;
}

export interface PresentationData {
  info: PresentationInfo;
  bytes: Uint8Array | null;
}

/** Each store is bound to a single local account scope. */
export interface PresentationStore {
  list(): Promise<PresentationInfo[]>;
  read(id: string): Promise<PresentationData | undefined>;
  /** Compare the previous version and commit metadata and content in one transaction.
   * An omitted body preserves the current bytes during a rename. */
  write(info: PresentationInfo, bytes?: Uint8Array | null): Promise<boolean>;
  /** If any version changed, leave the entire selection intact. */
  removeBatch(rows: PresentationInfo[]): Promise<boolean>;
  watch?(changed: () => void): () => void;
}
