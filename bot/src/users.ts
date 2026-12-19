// Users are known only by a salted hash of their Telegram id (SPEC §7).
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
