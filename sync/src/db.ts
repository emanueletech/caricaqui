// Writes merged stations to D1, keeping internal ids (and so the reports) stable across syncs.
import type { Db, MergedStation, SqlValue, Stmt } from './types.ts';
import { hashString } from './util.ts';

const MAX_PARAMS = 100; // D1 limit on bound parameters per statement
const BATCH_SIZE = 100; // statements per batch request
/** Safety net: never soft-delete more than this share of the active stations in one run. */
export const MAX_REMOVAL_SHARE = 0.2;
/** Default cap on rows written per run: the D1 free plan allows 100,000 a day, shared with every app on the account. */
export const DEFAULT_WRITE_BUDGET = 50_000;

// Estimated D1 rows written per station (each index entry counts as a row).
const COST_INSERT = 2; // table + lat/lon index
const COST_UPDATE = 3; // table + lat/lon index entry replaced when the position changes
const COST_REMOVE = 1;
const COST_ABSORB = 6; // kept row update + absorbed row + moved reports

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
  /** Stations left for the next run because of the write budget. */
  deferred: number;
  estimatedRowsWritten: number;
}

/** A group of statements that must run in the same transaction. */
interface Write {
  cost: number;
  stations: number;
  stmts: Stmt[];
  done: () => void;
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
  'id', 'name', 'address', 'city', 'province', 'lat', 'lon', 'operator', 'max_power_kw', 'access', 'connectors',
  'ocm_id', 'osm_id', 'data_hash', 'updated_at',
] as const;

function stationValues(id: number, s: MergedStation, hash: string, now: string): SqlValue[] {
  return [
    id, s.name, s.address, s.city, s.province, s.lat, s.lon, s.operator, s.maxPowerKw, s.access,
    JSON.stringify(s.connectors), s.ocmId, s.osmId, hash, now,
  ];
}

/** Active rows win over removed ones when two rows carry the same source id. */
function indexBy<K>(rows: ExistingRow[], key: (r: ExistingRow) => K | null): Map<K, ExistingRow> {
  const map = new Map<K, ExistingRow>();
  for (const r of rows) {
    const k = key(r);
    if (k === null) continue;
    const prev = map.get(k);
    if (!prev || (prev.removed_at !== null && r.removed_at === null)) map.set(k, r);
  }
  return map;
}

/**
 * Upserts the merged stations.
 * - A station keeps its row if the row holds its OCM id or OSM id.
 * - If OCM and OSM ids sit on two different rows, the OSM-only row is absorbed:
 *   its reports move to the kept row and it is soft-deleted.
 * - With `removeMissing`, active rows no source lists anymore are soft-deleted
 *   (unless that would remove more than MAX_REMOVAL_SHARE of them).
 * - Stops at `writeBudget` estimated rows written; the next run resumes, since
 *   rows not written still have an old (or no) hash.
 */
export async function applyToDb(
  db: Db,
  stations: MergedStation[],
  { now, removeMissing, writeBudget = DEFAULT_WRITE_BUDGET }: { now: string; removeMissing: boolean; writeBudget?: number },
): Promise<ApplyStats> {
  const existing = await db.all<ExistingRow>(db.prepare('SELECT id, ocm_id, osm_id, data_hash, removed_at FROM stations'));
  const byOcm = indexBy(existing, (r) => r.ocm_id);
  const byOsm = indexBy(existing, (r) => r.osm_id);

  // 1. Assign each merged station to a row (OCM id first, then OSM id).
  const claimed = new Set<number>();
  const target = new Map<MergedStation, ExistingRow>();
  const claim = (s: MergedStation, row: ExistingRow | undefined) => {
    if (!row || claimed.has(row.id)) return;
    claimed.add(row.id);
    target.set(s, row);
  };
  for (const s of stations) if (s.ocmId !== null) claim(s, byOcm.get(s.ocmId));
  for (const s of stations) if (!target.has(s) && s.osmId !== null) claim(s, byOsm.get(s.osmId));

  const stats: ApplyStats = {
    inserted: 0, updated: 0, unchanged: 0, removed: 0, absorbed: 0, removalSkipped: false, deferred: 0, estimatedRowsWritten: 0,
  };
  const writes: Write[] = [];
  const update = (id: number, s: MergedStation, hash: string) =>
    db
      .prepare(
        `UPDATE stations SET name=?, address=?, city=?, province=?, lat=?, lon=?, operator=?, max_power_kw=?, access=?,
         connectors=?, ocm_id=?, osm_id=?, data_hash=?, updated_at=?, removed_at=NULL WHERE id=?`,
      )
      .bind(...stationValues(id, s, hash, now).slice(1), id);

  // 2. Updates, and absorption of rows holding this station's OSM id that nobody claimed.
  const inserts: Array<{ s: MergedStation; hash: string }> = [];
  for (const s of stations) {
    const hash = stationHash(s);
    const row = target.get(s);
    if (!row) {
      inserts.push({ s, hash });
      continue;
    }
    const holder = s.osmId !== null ? byOsm.get(s.osmId) : undefined;
    if (holder && holder.id !== row.id && !claimed.has(holder.id)) {
      claimed.add(holder.id);
      writes.push({
        cost: COST_ABSORB,
        stations: 1,
        stmts: [
          db.prepare('UPDATE reports SET station_id=? WHERE station_id=?').bind(row.id, holder.id),
          db.prepare('UPDATE stations SET ocm_id=NULL, osm_id=NULL, removed_at=?, updated_at=? WHERE id=?').bind(now, now, holder.id),
          update(row.id, s, hash),
        ],
        done: () => {
          stats.absorbed++;
          stats.updated++;
        },
      });
      continue;
    }
    if (row.data_hash === hash && row.removed_at === null) {
      stats.unchanged++;
      continue;
    }
    writes.push({ cost: COST_UPDATE, stations: 1, stmts: [update(row.id, s, hash)], done: () => stats.updated++ });
  }

  // 3. Soft deletes.
  if (removeMissing) {
    const active = existing.filter((r) => r.removed_at === null);
    const missing = active.filter((r) => !claimed.has(r.id));
    if (active.length > 0 && missing.length > active.length * MAX_REMOVAL_SHARE) {
      stats.removalSkipped = true;
    } else {
      for (const r of missing) {
        writes.push({
          cost: COST_REMOVE,
          stations: 1,
          stmts: [db.prepare('UPDATE stations SET removed_at=?, updated_at=? WHERE id=?').bind(now, now, r.id)],
          done: () => stats.removed++,
        });
      }
    }
  }

  // 4. Inserts, several rows per statement.
  let nextId = existing.reduce((max, r) => Math.max(max, r.id), 0) + 1;
  const perStmt = Math.floor(MAX_PARAMS / STATION_COLS.length);
  for (let i = 0; i < inserts.length; i += perStmt) {
    const chunk = inserts.slice(i, i + perStmt);
    const values = chunk.flatMap(({ s, hash }) => stationValues(nextId++, s, hash, now));
    const placeholders = chunk.map(() => `(${STATION_COLS.map(() => '?').join(',')})`).join(',');
    writes.push({
      cost: COST_INSERT * chunk.length,
      stations: chunk.length,
      stmts: [db.prepare(`INSERT INTO stations (${STATION_COLS.join(',')}) VALUES ${placeholders}`).bind(...values)],
      done: () => (stats.inserted += chunk.length),
    });
  }

  // 5. Execute in batches, within the budget.
  let spent = 0;
  let pending: Write[] = [];
  const flush = async () => {
    if (pending.length === 0) return;
    await db.batch(pending.flatMap((w) => w.stmts));
    for (const w of pending) {
      w.done();
      stats.estimatedRowsWritten += w.cost;
    }
    pending = [];
  };
  for (const [i, w] of writes.entries()) {
    if (spent + w.cost > writeBudget) {
      stats.deferred = writes.slice(i).reduce((n, x) => n + x.stations, 0);
      break;
    }
    spent += w.cost;
    pending.push(w);
    if (pending.reduce((n, x) => n + x.stmts.length, 0) >= BATCH_SIZE) await flush();
  }
  await flush();
  return stats;
}
