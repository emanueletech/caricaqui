// Sync: Open Charge Map + OpenStreetMap -> D1.
import { applyToDb } from './db.ts';
import { writeMapSnapshot } from './snapshot.ts';
import { mergeSources } from './merge.ts';
import { fetchOcm } from './ocm.ts';
import { DEFAULT_OVERPASS_URLS, fetchOsmRegion, REGIONS } from './osm.ts';
import type { Db, SourceStation, SyncConfig } from './types.ts';
import { packJson, sleep, unpackJson } from './util.ts';

/** Stop starting new Overpass queries after this long. */
const OSM_TIME_BUDGET_MS = 30 * 60_000;
const PAUSE_BETWEEN_REGIONS_MS = 5_000;
const DEFAULT_OSM_REGIONS_PER_RUN = 5;

/** Refreshes the never-fetched regions plus the `perRun` stalest ones. Failures keep the old snapshot. */
async function refreshOsmRegions(db: Db, regions: string[], perRun: number, urls: string[], startedAt: number) {
  const rows = await db.all<{ region: string; fetched_at: string }>(db.prepare('SELECT region, fetched_at FROM sync_osm_regions'));
  const fetchedAt = new Map(rows.map((r) => [r.region, r.fetched_at]));
  const missing = regions.filter((r) => !fetchedAt.has(r));
  const stale = regions
    .filter((r) => fetchedAt.has(r))
    .sort((a, b) => fetchedAt.get(a)!.localeCompare(fetchedAt.get(b)!))
    .slice(0, perRun);

  const done: Record<string, number> = {};
  const failed: Record<string, string> = {};
  for (const [i, region] of [...missing, ...stale].entries()) {
    if (Date.now() - startedAt > OSM_TIME_BUDGET_MS) {
      failed[region] = 'time budget exhausted';
      continue;
    }
    if (i > 0) await sleep(PAUSE_BETWEEN_REGIONS_MS);
    try {
      const stations = await fetchOsmRegion(region, urls);
      await db.batch([
        db
          .prepare('INSERT OR REPLACE INTO sync_osm_regions (region, fetched_at, count, data) VALUES (?, ?, ?, ?)')
          .bind(region, new Date().toISOString(), stations.length, packJson(stations)),
      ]);
      done[region] = stations.length;
    } catch (err) {
      failed[region] = err instanceof Error ? err.message : String(err);
    }
  }
  return { done, failed };
}

async function loadOsmSnapshots(db: Db, regions: string[]): Promise<{ stations: SourceStation[]; missing: string[] }> {
  const rows = await db.all<{ region: string; data: string }>(db.prepare('SELECT region, data FROM sync_osm_regions'));
  const byRegion = new Map(rows.map((r) => [r.region, r.data]));
  const stations: SourceStation[] = [];
  for (const region of regions) {
    const data = byRegion.get(region);
    if (data) stations.push(...unpackJson<SourceStation[]>(data));
  }
  return { stations, missing: regions.filter((r) => !byRegion.has(r)) };
}

export interface SyncResult {
  status: 'ok' | 'partial' | 'skipped' | 'error';
  stats: Record<string, unknown>;
}

export async function runSync(db: Db, config: SyncConfig): Promise<SyncResult> {
  const startedAt = Date.now();
  const now = new Date(startedAt).toISOString();
  const sources = new Set(config.sources?.length ? config.sources : ['ocm', 'osm']);
  const subset = config.osmRegions ?? [];
  const regions = subset.length ? subset.filter((r) => r in REGIONS) : Object.keys(REGIONS);

  const [run] = await db.all<{ id: number }>(
    db.prepare("INSERT INTO sync_runs (started_at, status) VALUES (?, 'running') RETURNING id").bind(now),
  );
  const stats: Record<string, unknown> = { sources: [...sources], regions: subset.length ? regions : 'all' };
  let status: SyncResult['status'] = 'ok';

  try {
    let osm: SourceStation[] = [];
    if (sources.has('osm')) {
      const urls = config.overpassUrls?.length ? config.overpassUrls : DEFAULT_OVERPASS_URLS;
      stats.osmRefresh = await refreshOsmRegions(db, regions, config.osmRegionsPerRun ?? DEFAULT_OSM_REGIONS_PER_RUN, urls, startedAt);
      const snap = await loadOsmSnapshots(db, regions);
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
      if (!config.ocmApiKey) throw new Error('OCM_API_KEY is not set');
      ocm = await fetchOcm(config.ocmApiKey);
      stats.ocm = ocm.length;
    }

    const merged = mergeSources(ocm, osm);
    stats.merged = merged.stations.length;
    stats.duplicates = merged.matched;
    stats.osmCollapsed = merged.osmCollapsed;
    stats.ocmOutsideItaly = merged.outsideItaly;
    // Removing stations is safe only when every source was fully read.
    const complete = sources.has('ocm') && sources.has('osm') && subset.length === 0;
    const applied = await applyToDb(db, merged.stations, { now, removeMissing: complete, writeBudget: config.writeBudget });
    Object.assign(stats, applied);
    if (applied.deferred > 0) status = 'partial';
    stats.mapSnapshot = await writeMapSnapshot(db, now);
    return { status, stats };
  } catch (err) {
    status = 'error';
    stats.error = err instanceof Error ? err.message : String(err);
    return { status, stats };
  } finally {
    stats.seconds = Math.round((Date.now() - startedAt) / 1000);
    await db.batch([
      db
        .prepare('UPDATE sync_runs SET finished_at = ?, status = ?, stats = ? WHERE id = ?')
        .bind(new Date().toISOString(), status, JSON.stringify(stats), run.id),
    ]);
  }
}
