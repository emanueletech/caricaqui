// Community reports: anonymous, with anti-spam limits.
import type { Db } from '../../shared/db.ts';
import { type LastReport, REPORT_TTL_MS, type ReportType, statusCutoffs } from '../../shared/stations.ts';

/** One report per user per station in this window. */
export const SAME_STATION_WINDOW_MS = 6 * 3600_000;
/** Reports per user in 24 hours. */
export const DAILY_LIMIT = 30;

/** Short codes keep callback data small. */
export const REPORT_CODES: Record<string, ReportType> = { w: 'working', p: 'partial', b: 'broken', n: 'never_activated', o: 'occupied' };

/** Reports shown in a station's history (Mini App). */
export const HISTORY_SIZE = 5;

export async function recentReports(db: Db, stationId: number, now = Date.now()): Promise<LastReport[]> {
  return db.all<LastReport>(
    db
      .prepare('SELECT type, created_at AS at FROM reports WHERE station_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT ?')
      .bind(stationId, new Date(now - REPORT_TTL_MS).toISOString(), HISTORY_SIZE),
  );
}

/** Current status of every reported station, same rules as LAST_REPORT_SQL: [id, type, at][]. */
export async function currentStatuses(db: Db, now = Date.now()): Promise<[number, ReportType, string][]> {
  const rows = await db.all<{ station_id: number; type: ReportType; created_at: string }>(
    db
      .prepare(
        `SELECT station_id, type, created_at FROM reports
         WHERE created_at > ? AND (type <> 'occupied' OR created_at > ?) ORDER BY created_at DESC`,
      )
      .bind(...statusCutoffs(now)),
  );
  const seen = new Map<number, [number, ReportType, string]>();
  for (const r of rows) if (!seen.has(r.station_id)) seen.set(r.station_id, [r.station_id, r.type, r.created_at]);
  return [...seen.values()];
}

export type AddResult = 'ok' | 'too_soon' | 'daily_limit';

export async function addReport(db: Db, stationId: number, userHash: string, type: ReportType, now = Date.now()): Promise<AddResult> {
  const [row] = await db.all<{ same: number; day: number }>(
    db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM reports WHERE user_hash = ? AND station_id = ? AND created_at > ?) AS same,
           (SELECT COUNT(*) FROM reports WHERE user_hash = ? AND created_at > ?) AS day`,
      )
      .bind(
        userHash, stationId, new Date(now - SAME_STATION_WINDOW_MS).toISOString(),
        userHash, new Date(now - 24 * 3600_000).toISOString(),
      ),
  );
  if (row.same > 0) return 'too_soon';
  if (row.day >= DAILY_LIMIT) return 'daily_limit';
  // Conditional insert: a quick double tap still writes one report.
  await db.batch([
    db
      .prepare(
        `INSERT INTO reports (station_id, user_hash, type, created_at) SELECT ?, ?, ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM reports WHERE user_hash = ? AND station_id = ? AND created_at > ?)`,
      )
      .bind(stationId, userHash, type, new Date(now).toISOString(), userHash, stationId, new Date(now - SAME_STATION_WINDOW_MS).toISOString()),
  ]);
  return 'ok';
}
