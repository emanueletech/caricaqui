// Users are known only by a salted hash of their Telegram id.
import type { Db } from '../../shared/db.ts';
import { type Filters, parseFilters } from '../../shared/stations.ts';

export async function userHash(telegramId: number, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(String(telegramId)));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function loadFilters(db: Db, hash: string): Promise<Filters> {
  const [row] = await db.all<{ filters: string }>(db.prepare('SELECT filters FROM users WHERE user_hash = ?').bind(hash));
  return parseFilters(row?.filters);
}

export async function saveFilters(db: Db, hash: string, filters: Filters, now = new Date()): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO users (user_hash, filters, created_at) VALUES (?, ?, ?)
         ON CONFLICT (user_hash) DO UPDATE SET filters = excluded.filters`,
      )
      .bind(hash, JSON.stringify(filters), now.toISOString()),
  ]);
}

/** Day in Italy (YYYY-MM-DD): activity is kept per day, never with the time. */
export const romeDay = (now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(now);

// Per database (one per isolate) so tests with fresh databases are not skipped.
const touchedBy = new WeakMap<Db, Map<string, string>>();

/** Marks the user as active today: at most one write per user per day and isolate. */
export async function touchUser(db: Db, hash: string, now = new Date()): Promise<void> {
  const day = romeDay(now);
  let touched = touchedBy.get(db);
  if (!touched) touchedBy.set(db, (touched = new Map()));
  if (touched.get(hash) === day) return;
  await db.batch([
    db
      .prepare(
        `INSERT INTO users (user_hash, created_at, last_seen) VALUES (?, ?, ?)
         ON CONFLICT (user_hash) DO UPDATE SET last_seen = excluded.last_seen WHERE users.last_seen IS NOT excluded.last_seen`,
      )
      .bind(hash, now.toISOString(), day),
  ]);
  if (touched.size > 10_000) touched.clear();
  touched.set(hash, day);
}

export interface Stats {
  users: number;
  newUsers7: number;
  active1: number;
  active7: number;
  active30: number;
  reports: number;
  reports7: number;
  tips: number;
  stars: number;
}

export async function loadStats(db: Db, now = new Date()): Promise<Stats> {
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
  const [today, d7, d30] = [romeDay(now), romeDay(daysAgo(6)), romeDay(daysAgo(29))];
  const iso7 = daysAgo(7).toISOString();
  const [row] = await db.all<Stats>(
    db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM users) AS users,
           (SELECT COUNT(*) FROM users WHERE created_at > ?) AS newUsers7,
           (SELECT COUNT(*) FROM users WHERE last_seen = ?) AS active1,
           (SELECT COUNT(*) FROM users WHERE last_seen >= ?) AS active7,
           (SELECT COUNT(*) FROM users WHERE last_seen >= ?) AS active30,
           (SELECT COUNT(*) FROM reports) AS reports,
           (SELECT COUNT(*) FROM reports WHERE created_at > ?) AS reports7,
           (SELECT COUNT(*) FROM star_payments WHERE refunded_at IS NULL) AS tips,
           (SELECT COALESCE(SUM(amount), 0) FROM star_payments WHERE refunded_at IS NULL) AS stars`,
      )
      .bind(iso7, today, d7, d30, iso7),
  );
  return row;
}

/** Whether the user first used the bot before `iso`. */
export async function knownBefore(db: Db, hash: string, iso: string): Promise<boolean> {
  const rows = await db.all(db.prepare('SELECT 1 FROM users WHERE user_hash = ? AND created_at < ?').bind(hash, iso));
  return rows.length > 0;
}
