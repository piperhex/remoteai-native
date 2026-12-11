import type { MailboxCache, MailCatalog } from './cache';
import type { MailAccount, MailboxClient } from './client';

export class DirectoryError extends Error {}

export class MailboxDirectory {
  private pending?: Promise<{ catalog: MailCatalog; accounts: MailAccount[]; requested: number }>;
  private generation = 0;
  constructor(private client: MailboxClient, private cache: MailboxCache) {}

  private async fetch() {
    const requested = Date.now();
    try {
      const catalog = await this.client.providers();
      const accounts = await this.client.accounts(Boolean(catalog.providerMethods.other?.length));
      return { catalog, accounts, requested };
    } catch (error) {
      throw new DirectoryError(error instanceof Error ? error.message : String(error));
    }
  }

  async read(current: () => boolean, force = false) {
    const cached = !force && this.cache.directory();
    if (cached) return cached;
    const generation = this.generation;
    const pending = this.pending ??= this.fetch();
    try {
      const { catalog, accounts, requested } = await pending;
      if (!current() || this.generation !== generation) return;
      this.cache.saveDirectory(catalog, accounts, requested);
      return { ...catalog, accounts };
    } finally {
      if (this.pending === pending) this.pending = undefined;
    }
  }

  invalidatePending() { this.generation++; this.pending = undefined; }
}
