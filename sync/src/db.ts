// Writes merged stations to D1, keeping internal ids (and so the reports) stable across syncs.
import type { MergedStation } from './types';
import { hashString } from './util';

const MAX_PARAMS = 100; // D1 limit on bound parameters per statement
const BATCH_SIZE = 200; // statements per db.batch() call
/** Safety net: never soft-delete more than this share of the active stations in one run. */
export const MAX_REMOVAL_SHARE = 0.2;

interface ExistingRow {
  id: number;
  ocm_id: number | null;
  osm_id: string | null;
  data_hash: string | null;
  removed_at: string | null;
}

export interface ApplyStats {
  inserted: number;
  updated: number;
  unchanged: number;
  removed: number;
  absorbed: number;
  removalSkipped: boolean;
}

export function stationHash(s: MergedStation): string {
  return hashString(
    JSON.stringify([
      s.name, s.address, s.city, s.province, s.lat, s.lon, s.operator, s.maxPowerKw, s.access, s.ocmId, s.osmId,
      s.connectors.map((c) => [c.type, c.powerKw, c.quantity]),
    ]),
  );
}

const STATION_COLS = [
  'id', 'name', 'address', 'city', 'province', 'lat', 'lon', 'operator', 'max_power_kw', 'access',
  'ocm_id', 'osm_id', 'data_hash', 'updated_at',
] as const;

function stationValues(id: number, s: MergedStation, hash: string, now: string): unknown[] {
  return [id, s.name, s.address, s.city, s.province, s.lat, s.lon, s.operator, s.maxPowerKw, s.access, s.ocmId, s.osmId, hash, now];
}

function multiInsert(db: D1Database, table: string, cols: readonly string[], rows: unknown[][]): D1PreparedStatement[] {
  const perStmt = Math.floor(MAX_PARAMS / cols.length);
  const out: D1PreparedStatement[] = [];
  for (let i = 0; i < rows.length; i += perStmt) {
    const chunk = rows.slice(i, i + perStmt);
    const placeholders = chunk.map(() => `(${cols.map(() => '?').join(',')})`).join(',');
    out.push(db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${placeholders}`).bind(...chunk.flat()));
  }
  return out;
}

function inChunks(db: D1Database, sqlPrefix: string, ids: number[], extra: unknown[] = []): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  const size = MAX_PARAMS - extra.length;
  for (let i = 0; i < ids.length; i += size) {
    const chunk = ids.slice(i, i + size);
    out.push(db.prepare(`${sqlPrefix} (${chunk.map(() => '?').join(',')})`).bind(...extra, ...chunk));
  }
  return out;
}

async function runBatches(db: D1Database, stmts: D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < stmts.length; i += BATCH_SIZE) await db.batch(stmts.slice(i, i + BATCH_SIZE));
}

/**
 * Upserts the merged stations.
 * - A station keeps its row if the row holds its OCM id or OSM id.
 * - If OCM and OSM ids sit on two different rows, the OSM-only row is absorbed:
 *   its reports move to the kept row and it is soft-deleted.
 * - With `removeMissing`, active rows no source lists anymore are soft-deleted
 *   (unless that would remove more than MAX_REMOVAL_SHARE of them).
 */
export async function applyToDb(
  db: D1Database,
  stations: MergedStation[],
  { now, removeMissing }: { now: string; removeMissing: boolean },
): Promise<ApplyStats> {
  const existing = (await db.prepare('SELECT id, ocm_id, osm_id, data_hash, removed_at FROM stations').all<ExistingRow>()).results;
  const byId = new Map(existing.map((r) => [r.id, r]));
  const byOcm = new Map<number, ExistingRow>();
  const byOsm = new Map<string, ExistingRow>();
  for (const r of existing) {
    if (r.ocm_id !== null) byOcm.set(r.ocm_id, r);
    if (r.osm_id !== null) byOsm.set(r.osm_id, r);
  }

  // 1. Assign each merged station to a row (OCM id first, then OSM id).
  const claimed = new Map<number, MergedStation>(); // row id -> station
  const target = new Map<MergedStation, ExistingRow>();
  for (const s of stations) {
    const row = s.ocmId !== null ? byOcm.get(s.ocmId) : undefined;
    if (row && !claimed.has(row.id)) {
      claimed.set(row.id, s);
      target.set(s, row);
    }
  }
  for (const s of stations) {
    if (target.has(s) || s.osmId === null) continue;
    const row = byOsm.get(s.osmId);
    if (row && !claimed.has(row.id)) {
      claimed.set(row.id, s);
      target.set(s, row);
    }
  }

  // 2. Rows holding this station's OSM id but not claimed by anyone: absorb them.
  const absorbed: Array<{ from: number; into: number }> = [];
  for (const s of stations) {
    const row = target.get(s);
    if (!row || s.osmId === null) continue;
    const holder = byOsm.get(s.osmId);
    if (holder && holder.id !== row.id && !claimed.has(holder.id)) {
      absorbed.push({ from: holder.id, into: row.id });
      claimed.set(holder.id, s); // handled: must not be counted as missing
    }
  }

  // 3. Build the writes.
  const stats: ApplyStats = { inserted: 0, updated: 0, unchanged: 0, removed: 0, absorbed: absorbed.length, removalSkipped: false };
  const clearIds: number[] = []; // rows whose ocm_id/osm_id change: cleared first to avoid UNIQUE conflicts
  const idUpdates: D1PreparedStatement[] = []; // updates that change ocm_id/osm_id
  const updates: D1PreparedStatement[] = [];
  const insertRows: unknown[][] = [];
  const connectorRows: unknown[][] = [];
  const refreshedIds: number[] = [];
  let nextId = existing.reduce((max, r) => Math.max(max, r.id), 0) + 1;

  for (const s of stations) {
    const hash = stationHash(s);
    const row = target.get(s);
    if (!row) {
      const id = nextId++;
      insertRows.push(stationValues(id, s, hash, now));
      for (const c of s.connectors) connectorRows.push([id, c.type, c.powerKw, c.quantity]);
      stats.inserted++;
      continue;
    }
    if (row.data_hash === hash && row.removed_at === null) {
      stats.unchanged++;
      continue;
    }
    const idsChange = row.ocm_id !== s.ocmId || row.osm_id !== s.osmId;
    if (idsChange) clearIds.push(row.id);
    (idsChange ? idUpdates : updates).push(
      db
        .prepare(
          `UPDATE stations SET name=?, address=?, city=?, province=?, lat=?, lon=?, operator=?, max_power_kw=?, access=?,
           ocm_id=?, osm_id=?, data_hash=?, updated_at=?, removed_at=NULL WHERE id=?`,
        )
        .bind(...stationValues(row.id, s, hash, now).slice(1), row.id),
    );
    refreshedIds.push(row.id);
    for (const c of s.connectors) connectorRows.push([row.id, c.type, c.powerKw, c.quantity]);
    stats.updated++;
  }

  const absorbStmts: D1PreparedStatement[] = [];
  for (const { from, into } of absorbed) {
    clearIds.push(from);
    absorbStmts.push(db.prepare('UPDATE reports SET station_id=? WHERE station_id=?').bind(into, from));
    absorbStmts.push(db.prepare('UPDATE stations SET removed_at=?, updated_at=? WHERE id=?').bind(now, now, from));
  }

  let removeIds: number[] = [];
  if (removeMissing) {
    const active = existing.filter((r) => r.removed_at === null);
    removeIds = active.filter((r) => !claimed.has(r.id)).map((r) => r.id);
    if (active.length > 0 && removeIds.length > active.length * MAX_REMOVAL_SHARE) {
      stats.removalSkipped = true;
      removeIds = [];
    }
    stats.removed = removeIds.length;
  }

  // 4. Execute. Id changes go in one batch (= one transaction), so a failure
  // can never leave rows with released ids and the reports unlinked.
  const idStmts = [
    ...inChunks(db, 'UPDATE stations SET ocm_id=NULL, osm_id=NULL WHERE id IN', clearIds),
    ...absorbStmts,
    ...idUpdates,
  ];
  try {
    if (idStmts.length > 0) await db.batch(idStmts);
    await runBatches(db, [
      ...updates,
      ...inChunks(db, 'DELETE FROM connectors WHERE station_id IN', refreshedIds),
      ...multiInsert(db, 'stations', STATION_COLS, insertRows),
      ...multiInsert(db, 'connectors', ['station_id', 'type', 'power_kw', 'quantity'], connectorRows),
      ...inChunks(db, 'UPDATE stations SET removed_at=?, updated_at=? WHERE id IN', removeIds, [now, now]),
    ]);
  } catch (err) {
    // Partial write: forget the hashes written by this run so the next run rewrites those rows.
    await db.prepare('UPDATE stations SET data_hash=NULL WHERE updated_at=?').bind(now).run();
    throw err;
  }
  return stats;
}
