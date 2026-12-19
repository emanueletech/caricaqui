import { describe, expect, it } from 'vitest';
import { applyToDb } from '../src/db';
import type { MergedStation } from '../src/types';
import { createD1, rawDb } from './d1-shim';

function merged(p: Partial<MergedStation>): MergedStation {
  return {
    name: 'S', address: null, city: null, province: null, lat: 45, lon: 9, operator: null, maxPowerKw: 22, access: 'public',
    ocmId: null, osmId: null, connectors: [{ type: 'type2', powerKw: 22, quantity: 2 }], ...p,
  };
}

const T1 = '2026-12-01T02:17:00.000Z';
const T2 = '2026-12-02T02:17:00.000Z';

function rows(d1: D1Database) {
  return rawDb(d1).prepare('SELECT id, name, ocm_id, osm_id, removed_at FROM stations ORDER BY id').all();
}

describe('applyToDb', () => {
  it('inserts, then skips unchanged rows and updates changed ones', async () => {
    const db = createD1();
    const first = await applyToDb(db, [merged({ ocmId: 1 }), merged({ osmId: 'node/2' })], { now: T1, removeMissing: true });
    expect(first).toMatchObject({ inserted: 2, updated: 0 });
    expect(rawDb(db).prepare('SELECT count(*) AS n FROM connectors').get()).toEqual({ n: 2 });

    const second = await applyToDb(db, [merged({ ocmId: 1, name: 'Renamed' }), merged({ osmId: 'node/2' })], { now: T2, removeMissing: true });
    expect(second).toMatchObject({ inserted: 0, updated: 1, unchanged: 1 });
    expect(rows(db)[0]).toMatchObject({ id: 1, name: 'Renamed' });
    expect(rawDb(db).prepare('SELECT count(*) AS n FROM connectors').get()).toEqual({ n: 2 });
  });

  it('keeps the internal id when a station gains a second source', async () => {
    const db = createD1();
    await applyToDb(db, [merged({ osmId: 'node/5' })], { now: T1, removeMissing: true });
    await applyToDb(db, [merged({ ocmId: 7, osmId: 'node/5' })], { now: T2, removeMissing: true });
    expect(rows(db)).toEqual([{ id: 1, name: 'S', ocm_id: 7, osm_id: 'node/5', removed_at: null }]);
  });

  it('absorbs the OSM-only row into the OCM row and moves its reports', async () => {
    const db = createD1();
    await applyToDb(db, [merged({ ocmId: 7 }), merged({ osmId: 'node/5' })], { now: T1, removeMissing: true });
    rawDb(db).prepare("INSERT INTO reports (station_id, user_hash, type, created_at) VALUES (2, 'u', 'broken', ?)").run(T1);

    const stats = await applyToDb(db, [merged({ ocmId: 7, osmId: 'node/5' })], { now: T2, removeMissing: true });
    expect(stats).toMatchObject({ absorbed: 1, removed: 0 });
    expect(rows(db)).toEqual([
      { id: 1, name: 'S', ocm_id: 7, osm_id: 'node/5', removed_at: null },
      { id: 2, name: 'S', ocm_id: null, osm_id: null, removed_at: T2 },
    ]);
    expect(rawDb(db).prepare('SELECT station_id FROM reports').get()).toEqual({ station_id: 1 });
  });

  it('splits a pair that no longer matches without UNIQUE conflicts', async () => {
    const db = createD1();
    await applyToDb(db, [merged({ ocmId: 7, osmId: 'node/5' })], { now: T1, removeMissing: true });
    await applyToDb(db, [merged({ ocmId: 7 }), merged({ osmId: 'node/5', lat: 45.01 })], { now: T2, removeMissing: true });
    expect(rows(db)).toEqual([
      { id: 1, name: 'S', ocm_id: 7, osm_id: null, removed_at: null },
      { id: 2, name: 'S', ocm_id: null, osm_id: 'node/5', removed_at: null },
    ]);
  });

  it('soft-deletes missing stations, revives them, and refuses mass removals', async () => {
    const db = createD1();
    const all = Array.from({ length: 10 }, (_, i) => merged({ ocmId: i + 1 }));
    await applyToDb(db, all, { now: T1, removeMissing: true });

    const one = await applyToDb(db, all.slice(1), { now: T2, removeMissing: true });
    expect(one.removed).toBe(1);
    expect(rows(db)[0]).toMatchObject({ removed_at: T2 });

    const back = await applyToDb(db, all, { now: T2, removeMissing: true });
    expect(back.updated).toBe(1);
    expect(rows(db)[0]).toMatchObject({ removed_at: null });

    const mass = await applyToDb(db, all.slice(5), { now: T2, removeMissing: true });
    expect(mass).toMatchObject({ removed: 0, removalSkipped: true });

    const partial = await applyToDb(db, all.slice(1), { now: T2, removeMissing: false });
    expect(partial.removed).toBe(0);
  });

  it('writes large sets in chunks within the D1 parameter limit', async () => {
    const db = createD1();
    const many = Array.from({ length: 1234 }, (_, i) => merged({ ocmId: i + 1, lat: 45 + i / 1000 }));
    expect((await applyToDb(db, many, { now: T1, removeMissing: true })).inserted).toBe(1234);
    expect(rawDb(db).prepare('SELECT count(*) AS n FROM connectors').get()).toEqual({ n: 1234 });
  });
});
