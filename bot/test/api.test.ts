// Mini App API: initData checks and the JSON endpoints, on an in-memory database.
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalDb } from '../../shared/d1-local.ts';
import { decodeConnectors, encodeConnectors, toMapStation } from '../../shared/map.ts';
import { writeMapSnapshot } from '../../sync/src/snapshot.ts';
import { handleApi } from '../src/api.ts';
import { signInitData, validateInitData } from '../src/auth.ts';

const TOKEN = '123:abc';
let db: LocalDb;

async function initData(userId = 42, authDate = Math.floor(Date.now() / 1000)) {
  return signInitData({ auth_date: String(authDate), user: JSON.stringify({ id: userId, first_name: 'T' }) }, TOKEN);
}

async function call(method: string, path: string, body?: unknown, auth?: string, adminId?: number) {
  const res = await handleApi(
    new Request(`https://x${path}`, {
      method,
      headers: { Authorization: auth ?? `tma ${await initData()}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { db, botToken: TOKEN, userHashSalt: 'salt', adminId, tipInvoiceLink: async (stars) => `https://t.me/$invoice-${stars}` },
  );
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

beforeEach(() => {
  db = LocalDb.memory();
  db.raw
    .prepare(
      `INSERT INTO stations (id, name, lat, lon, operator, max_power_kw, connectors, updated_at)
       VALUES (7, 'Piazza', 45.1234567, 9.7654321, 'Ionity', 150, ?, '2026-12-01')`,
    )
    .run(JSON.stringify([{ type: 'ccs', powerKw: 150, quantity: 2 }, { type: 'type2', powerKw: null, quantity: 1 }]));
});

describe('initData', () => {
  it('accepts data signed with the bot token only', async () => {
    const raw = await initData(99);
    expect((await validateInitData(raw, TOKEN))?.userId).toBe(99);
    expect(await validateInitData(raw, '123:other')).toBeNull();
    expect(await validateInitData(raw.replace('99', '98'), TOKEN)).toBeNull();
  });
  it('rejects old data', async () => {
    expect(await validateInitData(await initData(1, Math.floor(Date.now() / 1000) - 2 * 86400), TOKEN)).toBeNull();
  });
});

describe('map encoding', () => {
  it('round-trips connectors and rounds coordinates', () => {
    const list = [{ type: 'ccs' as const, powerKw: 150, quantity: 2 }, { type: 'type2' as const, powerKw: null, quantity: 1 }];
    expect(encodeConnectors(list)).toBe('c150,t');
    expect(decodeConnectors('c150,t')).toEqual([{ type: 'ccs', powerKw: 150, quantity: 1 }, { type: 'type2', powerKw: null, quantity: 1 }]);
    expect(toMapStation(7, 45.1234567, 9.7654321, 149.6, list)).toEqual([7, 45.12346, 9.76543, 150, 'c150,t']);
  });
});

describe('handleApi', () => {
  it('refuses requests without valid initData', async () => {
    expect((await call('GET', '/api/map', undefined, '')).status).toBe(401);
    expect((await call('GET', '/api/map', undefined, 'tma user=1&hash=00')).status).toBe(401);
  });

  it('serves the map snapshot with filters and statuses', async () => {
    db.raw.prepare(`INSERT INTO snapshots VALUES ('map-stations:009', 'stale', '2026-01-01')`).run();
    await writeMapSnapshot(db, '2026-12-20T00:00:00Z');
    expect(db.raw.prepare('SELECT key FROM snapshots').all()).toEqual([{ key: 'map-stations:000' }]);
    await call('POST', '/api/report', { id: 7, type: 'broken' });
    const { status, body } = await call('GET', '/api/map');
    expect(status).toBe(200);
    expect(body.stations).toEqual([[7, 45.12346, 9.76543, 150, 'c150,t']]);
    expect(body.status).toEqual([[7, 'broken', expect.any(String)]]);
    expect(body.filters).toEqual({ power: [], connectors: [], onlyWorking: false });
    expect(body.admin).toBe(false);
  });

  it('serves the statistics to the admin only', async () => {
    expect((await call('GET', '/api/map', undefined, undefined, 42)).body.admin).toBe(true);
    const { status, body } = await call('GET', '/api/stats', undefined, undefined, 42);
    expect(status).toBe(200);
    expect(body).toMatchObject({ users: 1, reports: 0, tips: 0, stars: 0 }); // the admin, counted by the request itself
    expect((await call('GET', '/api/stats', undefined, undefined, 7)).status).toBe(403);
    expect((await call('GET', '/api/stats')).status).toBe(403);
  });

  it('returns details and history, and records reports with the bot limits', async () => {
    const first = await call('POST', '/api/report', { id: 7, type: 'working' });
    expect(first.body.station.last.type).toBe('working');
    expect(first.body.history).toHaveLength(1);
    expect((await call('POST', '/api/report', { id: 7, type: 'broken' })).body).toEqual({ error: 'too_soon' });
    expect((await call('POST', '/api/report', { id: 7, type: 'bogus' })).status).toBe(400);
    expect((await call('POST', '/api/report', { id: 9, type: 'partial' })).status).not.toBe(400);
    expect((await call('POST', '/api/report', { id: 8, type: 'working' })).status).toBe(404);
    const detail = await call('GET', '/api/station/7');
    expect(detail.body.station).toMatchObject({ id: 7, operator: 'Ionity', maxPowerKw: 150 });
    expect(detail.body.station.distanceM).toBeUndefined();
    expect((await call('GET', '/api/station/8')).status).toBe(404);
  });

  it('saves filters for the signed user, shared with the bot', async () => {
    const saved = await call('PUT', '/api/filters', { power: ['dc', 'x'], connectors: ['ccs'], onlyWorking: true });
    expect(saved.body.filters).toEqual({ power: ['dc'], connectors: ['ccs'], onlyWorking: true });
    expect(db.raw.prepare('SELECT filters FROM users').all()).toHaveLength(1);
  });

  it('creates a coffee invoice only for the offered amounts', async () => {
    expect((await call('POST', '/api/tip', { stars: 100 })).body).toEqual({ url: 'https://t.me/$invoice-100' });
    expect((await call('POST', '/api/tip', { stars: 1 })).status).toBe(400);
    expect((await call('POST', '/api/tip', { stars: 100 }, '')).status).toBe(401);
  });
});
