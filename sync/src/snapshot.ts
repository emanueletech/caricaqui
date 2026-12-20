// Writes the compact station list of the Mini App map (shared/map.ts) as a few rows: D1 limits each
// statement to 100 KB, so the JSON text is cut into chunks that the API joins back.
import type { Db } from '../../shared/db.ts';
import { toMapStation } from '../../shared/map.ts';
import type { Connector } from '../../shared/stations.ts';

export const MAP_SNAPSHOT_KEY = 'map-stations';
const CHUNK = 90_000; // characters, all ASCII

/** Row key of a chunk: sorts in order as text. */
export const chunkKey = (i: number) => `${MAP_SNAPSHOT_KEY}:${String(i).padStart(3, '0')}`;

export async function writeMapSnapshot(db: Db, now: string): Promise<{ stations: number; bytes: number }> {
  const rows = await db.all<{ id: number; lat: number; lon: number; max_power_kw: number | null; connectors: string }>(
    db.prepare('SELECT id, lat, lon, max_power_kw, connectors FROM stations WHERE removed_at IS NULL ORDER BY id'),
  );
  const data = JSON.stringify(rows.map((r) => toMapStation(r.id, r.lat, r.lon, r.max_power_kw, JSON.parse(r.connectors) as Connector[])));
  const chunks = Array.from({ length: Math.ceil(data.length / CHUNK) }, (_, i) => data.slice(i * CHUNK, (i + 1) * CHUNK));
  await db.batch([
    ...chunks.map((chunk, i) =>
      db
        .prepare(
          `INSERT INTO snapshots (key, data, updated_at) VALUES (?, ?, ?)
           ON CONFLICT (key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
        )
        .bind(chunkKey(i), chunk, now),
    ),
    // Chunks left over from a longer list.
    db.prepare(`DELETE FROM snapshots WHERE key LIKE '${MAP_SNAPSHOT_KEY}:%' AND key >= ?`).bind(chunkKey(chunks.length)),
  ]);
  return { stations: rows.length, bytes: data.length };
}
