import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import initSqlJs, { type Database } from 'sql.js';
import { createNativeMailCache, clearNativeMailCache } from './localCache';
import { MailboxCache } from '../../vendor/shared/mailbox/cache';
import { locateMail, type MailAccount } from '../../vendor/shared/mailbox/client';
import type { AuthSession } from '../types';

const sql = vi.hoisted(() => ({ db: null as Database | null }));
vi.mock('expo-file-system', () => ({ cacheDirectory: 'file:///cache/', getInfoAsync: async () => ({ exists: true }) }));
vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: (statement: string) => sql.db!.exec(statement),
    runAsync: (statement: string, ...args: string[]) => sql.db!.run(statement, args),
    getFirstAsync: (statement: string, ...args: string[]) => {
      const row = sql.db!.exec(statement, args)[0]?.values[0];
      return row ? { data: row[0] } : null;
    },
    withTransactionAsync: async (run: () => Promise<void>) => {
      sql.db!.exec('BEGIN');
      try { await run(); sql.db!.exec('COMMIT'); } catch (error) { sql.db!.exec('ROLLBACK'); throw error; }
    },
  }),
}));
beforeAll(async () => { sql.db = new (await initSqlJs()).Database(); });
afterAll(() => sql.db?.close());

const account: AuthSession = { baseUrl: 'https://example.test', email: 'one@example.test',
  accessToken: 'fixture', refreshToken: 'fixture' };
const key = '["a_%","INBOX","1"]';
const otherKey = '["a_2","INBOX","1"]';
it('persists large individual bodies and isolates servers, users and account prefixes', async () => {
  const cache = createNativeMailCache(account, () => true);
  const body = '正文'.repeat(600_000);
  await cache.write('list');
  await cache.writeDetail(key, body);
  await cache.writeDetail(otherKey, 'other');
  const nextSession = createNativeMailCache({ ...account, accessToken: 'renewed' }, () => true);
  expect(await nextSession.read()).toBe('list');
  expect(await nextSession.readDetail(key)).toBe(body);
  for (const override of [{ email: 'other@example.test' }, { baseUrl: 'https://another.test' }]) {
    const separate = createNativeMailCache({ ...account, ...override }, () => true);
    expect(await separate.read()).toBeNull();
    expect(await separate.readDetail(key)).toBeNull();
  }
  await cache.clearDetails('["a_%",');
  expect(await cache.readDetail(key)).toBeNull();
  expect(await cache.readDetail(otherKey)).toBe('other');
  await clearNativeMailCache(account);
  expect(await cache.read()).toBeNull();
  expect(await cache.readDetail(otherKey)).toBeNull();
});

it('serializes list updates and refuses delayed writes after logout', async () => {
  let current = true;
  const cache = createNativeMailCache(account, () => current);
  await Promise.all([cache.update(() => 'A'), cache.update(value => value + 'B')]);
  expect(await cache.read()).toBe('AB');
  const write = cache.writeDetail(key, 'late');
  current = false;
  await Promise.all([write, clearNativeMailCache(account), cache.write('late')]);
  const nextLogin = createNativeMailCache(account, () => true);
  expect(await nextLogin.read()).toBeNull();
  expect(await nextLogin.readDetail(key)).toBeNull();
});

const mailbox: MailAccount = { id: 'qq', email: account.email, provider: 'qq' };
const letter = (id: string) => locateMail({
  id, from: 'sender@example.test', subject: 'Letter ' + id, date: '', unread: true, body: 'Body ' + id, replyTo: '',
}, mailbox.id, 'INBOX');

it('upgrades a v1 offline cache and stores previews in batches without loading or rewriting the list', async () => {
  const storage = createNativeMailCache(account, () => true);
  const old = letter('1.1');
  const legacy = JSON.stringify({
    version: 1, accounts: [mailbox], folders: [], catalog: null, accountRevision: 1,
    views: [], details: [old.key], recentReads: [], bindings: {}, versions: [],
  });
  await storage.write(legacy);
  await storage.writeDetail(old.key, JSON.stringify({ binding: 0, message: old }));
  const cache = new MailboxCache(storage);
  await cache.restore();
  cache.saveDetail(letter('1.2'), 'preview');
  const upgraded = new MailboxCache(storage);
  expect((await upgraded.restore()).details).toHaveLength(2);
  expect(await upgraded.detail(old.key)).toEqual(old);
  expect(await storage.read()).toBe(legacy);
  const queries = vi.spyOn(sql.db!, 'exec');
  const writes = vi.spyOn(sql.db!, 'run');
  try {
    for (let i = 3; i <= 32; i++) upgraded.saveDetail(letter('1.' + i), 'preview');
    const restored = new MailboxCache(storage);
    expect((await restored.restore()).details).toHaveLength(32);
    expect(await restored.detail(letter('1.32').key)).toEqual(letter('1.32'));
    // The single list read belongs to the final restore.
    expect(queries.mock.calls.filter(([sql]) => sql.includes('FROM inbox'))).toHaveLength(1);
    expect(writes.mock.calls.filter(([sql]) => sql.includes('INTO inbox'))).toHaveLength(0);
    expect(writes.mock.calls.filter(([sql]) => sql.includes('INTO preview_index'))).toHaveLength(4);
    expect(writes.mock.calls.filter(([sql]) => sql.includes('INTO details'))).toHaveLength(30);
  } finally {
    queries.mockRestore();
    writes.mockRestore();
    await clearNativeMailCache(account);
  }
  expect(sql.db!.exec('SELECT * FROM preview_index')).toEqual([]);
  expect(await storage.readDetail(old.key)).toBeNull();
});

it('prevents stale previews from replacing a reader copy or surviving a rebind, unlink or logout', async () => {
  let active = true;
  const storage = createNativeMailCache(account, () => active);
  const reader = new MailboxCache(storage);
  const stale = new MailboxCache(storage);
  const saved = () => new MailboxCache(storage).restore();
  reader.accounts([mailbox], 1);
  await stale.restore();
  const detail = letter('1.1');
  reader.saveDetail({ ...detail, unread: false, body: 'Reader copy' });
  stale.saveDetail(detail, 'preview');
  const current = new MailboxCache(storage);
  expect((await current.restore()).recentReads).toHaveLength(1);
  expect((await current.detail(detail.key))?.body).toBe('Reader copy');
  reader.rebind(mailbox.id);
  stale.saveDetail(detail, 'preview');
  expect((await saved()).details).toEqual([]);
  expect(await storage.readDetail(detail.key)).toBeNull();
  reader.remove(mailbox.id, 2);
  reader.saveDetail(detail, 'preview');
  current.saveDetail(detail, 'preview');
  expect((await saved()).details).toEqual([]);
  expect(await storage.readDetail(detail.key)).toBeNull();
  stale.saveDetail(detail, 'preview');
  active = false;
  await clearNativeMailCache(account);
  await saved();
  expect(sql.db!.exec('SELECT * FROM preview_index')).toEqual([]);
  const nextLogin = createNativeMailCache(account, () => true);
  expect(await nextLogin.readDetail(detail.key)).toBeNull();
  expect(await nextLogin.read()).toBeNull();
});
