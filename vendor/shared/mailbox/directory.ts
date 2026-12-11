import type { MailboxCache, MailCatalog } from './cache';
import type { MailAccount, MailboxClient } from './client';

export class DirectoryError extends Error {}
export type DirectoryPolicy = 'cached' | 'accounts' | 'reload';
interface DirectoryResult { catalog: MailCatalog; accounts: MailAccount[]; requested: number }

export class MailboxDirectory {
  private pending?: { fetchesCatalog: boolean; result: Promise<DirectoryResult> };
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

  invalidatePending() { this.generation++; this.pending = undefined; }
}
