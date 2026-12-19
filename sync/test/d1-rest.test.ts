import { afterEach, describe, expect, it, vi } from 'vitest';
import { RestDb } from '../src/d1-rest.ts';

const calls: Array<{ url: string; init: RequestInit }> = [];

function mockApi(results: unknown[]) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url.includes('/d1/database?name=')) {
      return Response.json({ success: true, result: [{ uuid: 'db-uuid', name: 'caricaqui' }] });
    }
    return Response.json({ success: true, result: results });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  calls.length = 0;
});

describe('RestDb', () => {
  it('finds the database by name and sends queries and batches', async () => {
    mockApi([{ results: [{ id: 1 }] }]);
    const db = await RestDb.connect('acc', 'tok', 'caricaqui');
    expect(calls[0].url).toBe('https://api.cloudflare.com/client/v4/accounts/acc/d1/database?name=caricaqui');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok');

    expect(await db.all(db.prepare('SELECT id FROM stations WHERE lat > ?').bind(45))).toEqual([{ id: 1 }]);
    expect(calls[1].url).toBe('https://api.cloudflare.com/client/v4/accounts/acc/d1/database/db-uuid/query');
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ sql: 'SELECT id FROM stations WHERE lat > ?', params: [45] });

    await db.batch([db.prepare('UPDATE a SET b = ?').bind(null), db.prepare('DELETE FROM c')]);
    expect(JSON.parse(String(calls[2].init.body))).toEqual({
      batch: [{ sql: 'UPDATE a SET b = ?', params: [null] }, { sql: 'DELETE FROM c', params: [] }],
    });
  });

  it('throws on API errors', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ success: false, errors: [{ code: 7500, message: 'no such table: x' }], result: null }));
    await expect(RestDb.connect('acc', 'tok', 'caricaqui')).rejects.toThrow('D1 API: no such table: x');
  });
});
