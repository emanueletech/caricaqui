// JSON API of the Mini App. Every request carries the signed initData (`Authorization: tma <initData>`):
// the user is known only through it, then only as a salted hash.
import type { Db } from '../../shared/db.ts';
import { parseFilters, type ReportType } from '../../shared/stations.ts';
import { validateInitData } from './auth.ts';
import { getStation } from './nearby.ts';
import { addReport, currentStatuses, recentReports } from './reports.ts';
import { isTipAmount } from './supporters.ts';
import { loadFilters, loadStats, saveFilters, touchUser, userHash } from './users.ts';

export interface ApiConfig {
  db: Db;
  botToken: string;
  userHashSalt: string;
  /** Telegram id of the owner: statistics in the Mini App. */
  adminId?: number;
  /** Stars invoice link for a coffee (createInvoiceLink). */
  tipInvoiceLink: (stars: number) => Promise<string>;
}

const MAP_SNAPSHOT_KEY = 'map-stations'; // sync/src/snapshot.ts: chunks 'map-stations:000', ':001'…
const SNAPSHOT_TTL_MS = 10 * 60_000;
const REPORT_TYPES: ReportType[] = ['working', 'partial', 'broken', 'never_activated', 'occupied'];

let snapshot: { data: string; at: number } | undefined;

const json = (body: unknown, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/** The station list changes once a night: kept in memory for a few minutes per isolate. */
async function mapStations(db: Db, now: number): Promise<string> {
  if (snapshot && now - snapshot.at < SNAPSHOT_TTL_MS) return snapshot.data;
  const rows = await db.all<{ data: string }>(
    db.prepare(`SELECT data FROM snapshots WHERE key LIKE '${MAP_SNAPSHOT_KEY}:%' ORDER BY key`),
  );
  snapshot = { data: rows.map((r) => r.data).join('') || '[]', at: now };
  return snapshot.data;
}

async function stationDetail(db: Db, id: number) {
  const station = await getStation(db, id);
  if (!station) return null;
  const { distanceM: _, ...rest } = station;
  return { station: rest, history: await recentReports(db, id) };
}

export async function handleApi(req: Request, config: ApiConfig): Promise<Response> {
  const { db } = config;
  const auth = req.headers.get('Authorization') ?? '';
  const init = auth.startsWith('tma ') ? await validateInitData(auth.slice(4), config.botToken) : null;
  if (!init) return json({ error: 'unauthorized' }, 401);
  const hash = await userHash(init.userId, config.userHashSalt);
  await touchUser(db, hash);
  const path = new URL(req.url).pathname;

  if (req.method === 'GET' && path === '/api/map') {
    const now = Date.now();
    const [filters, status, stations] = await Promise.all([loadFilters(db, hash), currentStatuses(db, now), mapStations(db, now)]);
    const admin = config.adminId !== undefined && init.userId === config.adminId;
    // The snapshot is already JSON: spliced in, never parsed.
    return json(`{"admin":${admin},"filters":${JSON.stringify(filters)},"status":${JSON.stringify(status)},"stations":${stations}}`);
  }

  const station = path.match(/^\/api\/station\/(\d+)$/);
  if (req.method === 'GET' && station) {
    const detail = await stationDetail(db, Number(station[1]));
    return detail ? json(detail) : json({ error: 'not_found' }, 404);
  }

  if (req.method === 'PUT' && path === '/api/filters') {
    const filters = parseFilters(await req.text());
    await saveFilters(db, hash, filters);
    return json({ filters });
  }

  if (req.method === 'POST' && path === '/api/report') {
    const body = (await req.json().catch(() => ({}))) as { id?: unknown; type?: unknown };
    const id = Number(body.id);
    const type = body.type as ReportType;
    if (!Number.isInteger(id) || !REPORT_TYPES.includes(type)) return json({ error: 'bad_request' }, 400);
    if (!(await getStation(db, id))) return json({ error: 'not_found' }, 404);
    const result = await addReport(db, id, hash, type);
    if (result !== 'ok') return json({ error: result }, 429);
    return json({ ok: true, ...(await stationDetail(db, id)) });
  }

  if (req.method === 'GET' && path === '/api/stats') {
    if (config.adminId === undefined || init.userId !== config.adminId) return json({ error: 'forbidden' }, 403);
    return json(await loadStats(db));
  }

  if (req.method === 'POST' && path === '/api/tip') {
    const body = (await req.json().catch(() => ({}))) as { stars?: unknown };
    const stars = Number(body.stars);
    if (!isTipAmount(stars)) return json({ error: 'bad_request' }, 400);
    return json({ url: await config.tipInvoiceLink(stars) });
  }

  return json({ error: 'not_found' }, 404);
}
