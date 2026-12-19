// Nightly sync: Open Charge Map + OpenStreetMap -> D1.
import { applyToDb, type ApplyStats } from './db';
import { mergeSources } from './merge';
import { fetchOcm } from './ocm';
import { DEFAULT_OVERPASS_URLS, fetchOsmRegion, REGIONS } from './osm';
import type { Env, SourceStation } from './types';
import { gunzipJson, gzipJson, sleep } from './util';

/** Stop starting new Overpass queries after this long, to stay well inside the 15 min cron limit. */
const OSM_TIME_BUDGET_MS = 10 * 60_000;
const PAUSE_BETWEEN_REGIONS_MS = 5_000;

const list = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

interface RegionRow {
  region: string;
  fetched_at: string;
}

/** Refreshes the never-fetched regions plus the `perRun` stalest ones. Failures keep the old snapshot. */
async function refreshOsmRegions(env: Env, regions: string[], perRun: number, startedAt: number) {
  const rows = (await env.DB.prepare('SELECT region, fetched_at FROM sync_osm_regions').all<RegionRow>()).results;
  const fetchedAt = new Map(rows.map((r) => [r.region, r.fetched_at]));
  const missing = regions.filter((r) => !fetchedAt.has(r));
  const stale = regions
    .filter((r) => fetchedAt.has(r))
    .sort((a, b) => fetchedAt.get(a)!.localeCompare(fetchedAt.get(b)!))
    .slice(0, perRun);

  const urls = list(env.OVERPASS_URLS);
  const done: Record<string, number> = {};
  const failed: Record<string, string> = {};
  for (const region of [...missing, ...stale]) {
    if (Date.now() - startedAt > OSM_TIME_BUDGET_MS) {
      failed[region] = 'time budget exhausted';
      continue;
    }
    if (Object.keys(done).length + Object.keys(failed).length > 0) await sleep(PAUSE_BETWEEN_REGIONS_MS);
    try {
      const stations = await fetchOsmRegion(region, urls.length ? urls : DEFAULT_OVERPASS_URLS);
      await env.DB.prepare(
        'INSERT OR REPLACE INTO sync_osm_regions (region, fetched_at, count, data) VALUES (?, ?, ?, ?)',
      )
        .bind(region, new Date().toISOString(), stations.length, await gzipJson(stations))
        .run();
      done[region] = stations.length;
    } catch (err) {
      failed[region] = err instanceof Error ? err.message : String(err);
    }
  }
  return { done, failed };
}

async function loadOsmSnapshots(env: Env, regions: string[]): Promise<{ stations: SourceStation[]; missing: string[] }> {
  const stations: SourceStation[] = [];
  const found = new Set<string>();
  for (const region of regions) {
    const row = await env.DB.prepare('SELECT data FROM sync_osm_regions WHERE region = ?').bind(region).first<{ data: number[] | ArrayBuffer }>();
    if (!row) continue;
    found.add(region);
    stations.push(...(await gunzipJson<SourceStation[]>(row.data)));
  }
  return { stations, missing: regions.filter((r) => !found.has(r)) };
}

export interface SyncResult {
  status: 'ok' | 'skipped' | 'error';
  stats: Record<string, unknown>;
}

export async function runSync(env: Env): Promise<SyncResult> {
  const startedAt = Date.now();
  const now = new Date(startedAt).toISOString();
  const sources = new Set(list(env.SYNC_SOURCES).length ? list(env.SYNC_SOURCES) : ['ocm', 'osm']);
  const regionSubset = list(env.SYNC_OSM_REGIONS);
  const regions = regionSubset.length ? regionSubset.filter((r) => r in REGIONS) : Object.keys(REGIONS);
  const perRun = Number.parseInt(env.OSM_REGIONS_PER_RUN ?? '', 10);

  const run = await env.DB.prepare("INSERT INTO sync_runs (started_at, status) VALUES (?, 'running') RETURNING id")
    .bind(now)
    .first<{ id: number }>();
  const stats: Record<string, unknown> = { sources: [...sources], regions: regionSubset.length ? regions : 'all' };
  let status: SyncResult['status'] = 'ok';

  try {
    let osm: SourceStation[] = [];
    if (sources.has('osm')) {
      stats.osmRefresh = await refreshOsmRegions(env, regions, Number.isFinite(perRun) ? perRun : regions.length, startedAt);
      const snap = await loadOsmSnapshots(env, regions);
      if (snap.missing.length > 0) {
        // Merging without some regions would make their OSM-only stations look removed.
        status = 'skipped';
        stats.reason = `no OSM snapshot yet for ${snap.missing.join(', ')}`;
        return { status, stats };
      }
      osm = snap.stations;
      stats.osm = osm.length;
    }

    let ocm: SourceStation[] = [];
    if (sources.has('ocm')) {
      if (!env.OCM_API_KEY) throw new Error('OCM_API_KEY is not set');
      ocm = await fetchOcm(env.OCM_API_KEY);
      stats.ocm = ocm.length;
    }

    const merged = mergeSources(ocm, osm);
    stats.merged = merged.stations.length;
    stats.duplicates = merged.matched;
    stats.osmCollapsed = merged.osmCollapsed;
    // Removing stations is safe only when every source was fully read.
    const complete = sources.has('ocm') && sources.has('osm') && regionSubset.length === 0;
    const applied: ApplyStats = await applyToDb(env.DB, merged.stations, { now, removeMissing: complete });
    Object.assign(stats, applied);
    return { status, stats };
  } catch (err) {
    status = 'error';
    stats.error = err instanceof Error ? err.message : String(err);
    return { status, stats };
  } finally {
    stats.seconds = Math.round((Date.now() - startedAt) / 1000);
    await env.DB.prepare('UPDATE sync_runs SET finished_at = ?, status = ?, stats = ? WHERE id = ?')
      .bind(new Date().toISOString(), status, JSON.stringify(stats), run!.id)
      .run();
    console.log(JSON.stringify({ event: 'sync', status, ...stats }));
  }
}

export default {
  async fetch(): Promise<Response> {
    return new Response('Not found', { status: 404 });
  },
  async scheduled(_controller, env): Promise<void> {
    const result = await runSync(env);
    // Make the failure visible in the Cron Events dashboard.
    if (result.status === 'error') throw new Error(String(result.stats.error));
  },
} satisfies ExportedHandler<Env>;
