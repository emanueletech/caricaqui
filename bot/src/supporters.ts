// "Offri un caffè": voluntary tips in Telegram Stars and the public supporters list.
import type { Db } from '../../shared/db.ts';

export const TIP_AMOUNTS = [50, 100, 250, 500] as const;
/** Name of each amount: the Mini App card and the invoice title ("Vuoi acquistare <name> su Carica Qui"). */
export const TIP_NAMES: Record<number, string> = { 50: 'Un caffè', 100: 'Caffè e cornetto', 250: 'Colazione al bar', 500: 'Pieno di energia' };
export const TIP_PAYLOAD = 'tip';
export const isTipAmount = (n: number) => (TIP_AMOUNTS as readonly number[]).includes(n);

export type Listing = 'username' | 'name' | 'no';
/** Same tiers as Pari, so the shared supporters page can merge both lists. */
export type Tier = 'diamond' | 'gold' | 'star';
export const tierOf = (total: number): Tier => (total >= 1000 ? 'diamond' : total >= 250 ? 'gold' : 'star');

/** Records a paid tip once (Telegram may resend the update). */
export async function recordTip(db: Db, hash: string, chargeId: string, amount: number, now = new Date()): Promise<void> {
  await db.batch([
    db
      .prepare('INSERT INTO star_payments (charge_id, user_hash, amount, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (charge_id) DO NOTHING')
      .bind(chargeId, hash, amount, now.toISOString()),
  ]);
}

/** True only the first time: the person is hidden until they answer, and asked only once. */
export async function claimListingQuestion(db: Db, hash: string): Promise<boolean> {
  const [row] = await db.all<{ listing: string }>(db.prepare('SELECT listing FROM supporters WHERE user_hash = ?').bind(hash));
  if (row) return false;
  await db.batch([db.prepare(`INSERT INTO supporters (user_hash, listing) VALUES (?, 'no') ON CONFLICT (user_hash) DO NOTHING`).bind(hash)]);
  return true;
}

export async function setListing(db: Db, hash: string, listing: Listing, name: string | null): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO supporters (user_hash, listing, name) VALUES (?, ?, ?)
         ON CONFLICT (user_hash) DO UPDATE SET listing = excluded.listing, name = excluded.name`,
      )
      .bind(hash, listing, listing === 'no' ? null : name),
  ]);
}

export interface Tip {
  id: number;
  amount: number;
  createdAt: string;
}

/** The person's tips that can still be refunded, newest first. */
export async function refundableTips(db: Db, hash: string): Promise<Tip[]> {
  return db.all<Tip>(
    db
      .prepare('SELECT id, amount, created_at AS createdAt FROM star_payments WHERE user_hash = ? AND refunded_at IS NULL ORDER BY id DESC LIMIT 5')
      .bind(hash),
  );
}

/** One of the person's own tips, if not refunded yet. */
export async function refundableTip(db: Db, hash: string, id: number): Promise<{ chargeId: string; amount: number } | null> {
  const [row] = await db.all<{ chargeId: string; amount: number }>(
    db.prepare('SELECT charge_id AS chargeId, amount FROM star_payments WHERE id = ? AND user_hash = ? AND refunded_at IS NULL').bind(id, hash),
  );
  return row ?? null;
}

export async function markRefunded(db: Db, id: number, now = new Date()): Promise<void> {
  await db.batch([db.prepare('UPDATE star_payments SET refunded_at = ? WHERE id = ?').bind(now.toISOString(), id)]);
}

export interface PublicSupporters {
  /** Only people who chose to be listed, biggest first. */
  listed: { name: string; tier: Tier }[];
  /** Everyone else who gave Stars. */
  others: number;
}

export async function publicSupporters(db: Db): Promise<PublicSupporters> {
  const rows = await db.all<{ name: string | null; listing: string | null; total: number }>(
    db.prepare(
      `SELECT s.name, s.listing, SUM(p.amount) AS total
       FROM star_payments p LEFT JOIN supporters s ON s.user_hash = p.user_hash
       WHERE p.refunded_at IS NULL
       GROUP BY p.user_hash ORDER BY total DESC, MIN(p.id) LIMIT 500`,
    ),
  );
  const listed = rows.filter((r) => r.name && r.listing !== 'no').map((r) => ({ name: r.name!, tier: tierOf(r.total) }));
  return { listed, others: rows.length - listed.length };
}
