// Community reports (SPEC §3.4): anonymous, with anti-spam limits.
import type { Db } from '../../shared/db.ts';
import { REPORT_TTL_MS, type LastReport, type ReportType } from '../../shared/stations.ts';

/** One report per user per station in this window. */
export const SAME_STATION_WINDOW_MS = 6 * 3600_000;
/** Reports per user in 24 hours. */
export const DAILY_LIMIT = 30;
/** Reports shown in a station's history. */
export const HISTORY_SIZE = 5;

/** Short codes keep callback data small. */
export const REPORT_CODES: Record<string, ReportType> = { w: 'working', b: 'broken', n: 'never_activated', o: 'occupied' };

export async function recentReports(db: Db, stationId: number, now = Date.now()): Promise<LastReport[]> {
  return db.all<LastReport>(
    db
      .prepare('SELECT type, created_at AS at FROM reports WHERE station_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT ?')
      .bind(stationId, new Date(now - REPORT_TTL_MS).toISOString(), HISTORY_SIZE),
  );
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
