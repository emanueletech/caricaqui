// Whole sync run with Open Charge Map and Overpass mocked.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runSync } from '../src/index';
import { REGIONS } from '../src/osm';
import type { Env } from '../src/types';
import { createD1, rawDb } from './d1-shim';

vi.mock('../src/util', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/util')>()),
  sleep: () => Promise.resolve(),
}));

const regionCodes = Object.keys(REGIONS);
let overpassDown = new Set<string>();
let ocmPois: unknown[] = [];

function mockFetch() {
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.host === 'api.openchargemap.io') {
      if (url.pathname.endsWith('/referencedata')) {
        return Response.json({ Operators: [{ ID: 5, Title: 'Ionity' }], ConnectionTypes: [{ ID: 33, Title: 'CCS (Type 2)' }] });
      }
      const after = Number(url.searchParams.get('greaterthanid'));
      return Response.json(ocmPois.filter((p) => (p as { ID: number }).ID > after).slice(0, 1));
    }
    const query = new URLSearchParams(String(init?.body)).get('data') ?? '';
    const region = query.match(/"ISO3166-2"="(IT-\d+)"/)![1];
    if (overpassDown.has(region)) return new Response('bad request', { status: 400 }); // not retried: keeps the test fast
    const n = regionCodes.indexOf(region);
    return Response.json({
      elements: [{ type: 'node', id: 1000 + n, lat: 40 + n / 10, lon: 10, tags: { amenity: 'charging_station', operator: 'Ionity' } }],
    });
  });
}

const poi = (id: number, lat: number) => ({
  ID: id, OperatorID: 5, UsageTypeID: 1, AddressInfo: { Title: `OCM ${id}`, Latitude: lat, Longitude: 10 },
  Connections: [{ ConnectionTypeID: 33, PowerKW: 350, Quantity: 4 }],
});

function env(db: D1Database, extra: Partial<Env> = {}): Env {
  return { DB: db, OCM_API_KEY: 'test', ...extra };
}

afterEach(() => {
  vi.unstubAllGlobals();
  overpassDown = new Set();
});

describe('runSync', () => {
  it('skips the merge until every region has a snapshot, then merges and deduplicates', async () => {
    mockFetch();
    ocmPois = [poi(1, 40), poi(2, 45)]; // poi 1 sits on the first region's OSM node
    const db = createD1();

    overpassDown = new Set(['IT-88']);
    const first = await runSync(env(db));
    expect(first.status).toBe('skipped');
    expect(first.stats.reason).toContain('IT-88');
    expect(rawDb(db).prepare('SELECT count(*) AS n FROM stations').get()).toEqual({ n: 0 });

    overpassDown = new Set();
    const second = await runSync(env(db, { OSM_REGIONS_PER_RUN: '0' }));
    expect(second.status).toBe('ok');
    expect(second.stats).toMatchObject({ osm: 20, ocm: 2, duplicates: 1, merged: 21, inserted: 21 });
    expect((second.stats.osmRefresh as { done: object }).done).toEqual({ 'IT-88': 1 }); // only the missing one
    expect(rawDb(db).prepare('SELECT ocm_id, osm_id, operator, max_power_kw FROM stations WHERE ocm_id = 1').get()).toEqual({
      ocm_id: 1, osm_id: 'node/1000', operator: 'Ionity', max_power_kw: 350,
    });

    const runs = rawDb(db).prepare('SELECT status FROM sync_runs ORDER BY id').all();
    expect(runs).toEqual([{ status: 'skipped' }, { status: 'ok' }]);
  });

  it('records an error and writes nothing when Open Charge Map fails', async () => {
    mockFetch();
    const db = createD1();
    const result = await runSync(env(db, { OCM_API_KEY: '' }));
    expect(result).toMatchObject({ status: 'error', stats: { error: 'OCM_API_KEY is not set' } });
    expect(rawDb(db).prepare('SELECT count(*) AS n FROM stations').get()).toEqual({ n: 0 });
    expect(rawDb(db).prepare('SELECT status FROM sync_runs').get()).toEqual({ status: 'error' });
  });
});
