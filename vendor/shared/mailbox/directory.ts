import type { MailboxCache, MailCatalog } from './cache';
import type { MailAccount, MailboxClient, MailFolder } from './client';
import { inboxFolder } from './storeState';
import { INBOX_FOLDER } from './combinedInbox';

export class DirectoryError extends Error {}
export type DirectoryPolicy = 'cached' | 'accounts' | 'reload';
interface DirectoryResult { catalog: MailCatalog; accounts: MailAccount[]; requested: number }
type PublishFolders = (folders: MailFolder[]) => boolean;
interface FolderDiscovery {
  id: string;
  initial: Promise<MailFolder[] | undefined>;
}

export class MailboxDirectory {
  private pending?: { fetchesCatalog: boolean; result: Promise<DirectoryResult> };
  private pendingFolders?: FolderDiscovery;
  private generation = 0;
  constructor(private client: MailboxClient, private cache: MailboxCache) {}

  private async fetch(cachedCatalog?: MailCatalog) {
    const requested = Date.now();
    try {
      const catalog = cachedCatalog ?? await this.client.providers();
      const accounts = await this.client.accounts(Boolean(catalog.providerMethods.other?.length));
      return { catalog, accounts, requested };
    } catch (error) {
      throw new DirectoryError(error instanceof Error ? error.message : String(error));
    }
  }

  async read(current: () => boolean, policy: DirectoryPolicy) {
    const cached = this.cache.directory();
    if (cached && policy === 'cached') return cached;
    const cachedCatalog = policy === 'accounts' ? cached : undefined;
    if (this.pending && !this.pending.fetchesCatalog && !cachedCatalog) this.invalidatePending();
    const generation = this.generation;
    const pending = this.pending ??= { fetchesCatalog: !cachedCatalog, result: this.fetch(cachedCatalog) };
    try {
      const { catalog, accounts, requested } = await pending.result;
      if (!current() || this.generation !== generation) return;
      if (pending.fetchesCatalog) this.cache.saveDirectory(catalog, accounts, requested);
      else this.cache.accounts(accounts, requested);
      return { ...catalog, accounts };
    } finally {
      if (this.pending === pending) this.pending = undefined;
    }
  }

  selectAccount(id: string) {
    if (this.pendingFolders?.id !== id) this.pendingFolders = undefined;
  }

  // Publish LIST as soon as possible. Providers without LIST-STATUS can fill counts independently.
  folders(id: string, deferred: boolean, publish: PublishFolders) {
    // Keep the original request time and binding when another refresh joins an in-flight count.
    if (this.pendingFolders?.id === id) return this.pendingFolders.initial;
    const request = deferred && this.client.folderListing ? this.client.folderListing(id)
      : this.client.folders(id).then(folders => ({ folders, countsPending: false }));
    const current = () => this.pendingFolders === pending;
    const finish = () => { if (current()) this.pendingFolders = undefined; };
    const pending: FolderDiscovery = {
      id,
      initial: request.then(({ folders, countsPending }) => {
        if (!current()) return;
        if (publish(folders) && countsPending) {
          void this.client.folders(id).then(counted => {
            if (current()) publish(counted);
          }).catch(() => {}).finally(finish);
        } else finish();
        return folders;
      }).catch(() => { finish(); return undefined; }),
    };
    this.pendingFolders = pending;
    return pending.initial;
  }

  invalidatePending() {
    this.generation++;
    this.pending = undefined;
    this.pendingFolders = undefined;
  }
}

export function initialFolder(id: string, folders: MailFolder[], saved?: string) {
  return id ? saved || inboxFolder(folders)?.id || INBOX_FOLDER : '';
}

export function visibleFolders(folders: MailFolder[], selected: string, total: number | null) {
  if (!selected) return folders;
  const current = folders.find(item => item.id === selected);
  if (!current) {
    const folder = { id: selected, name: selected, ...(total !== null && { total }) };
    return [folder, ...folders];
  }
  if (total === null || total === current.total) return folders;
  return folders.map(item => item === current ? { ...item, total } : item);
}
