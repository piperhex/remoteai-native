import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import initSqlJs, { type Database } from 'sql.js';
import { createNativeMailCache, clearNativeMailCache } from './localCache';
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
