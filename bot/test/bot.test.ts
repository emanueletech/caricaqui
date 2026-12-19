// Bot handlers driven with fake updates; Telegram API calls are captured, not sent.
import type { Update } from 'grammy/types';
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalDb } from '../../shared/d1-local.ts';
import { createBot, mainKeyboard, toggleFilter } from '../src/bot.ts';
import { NO_FILTERS } from '../../shared/stations.ts';

const USER = { id: 42, is_bot: false, first_name: 'Test' };
const CHAT = { id: 42, type: 'private' as const, first_name: 'Test' };
const BOT_INFO = {
  id: 1, is_bot: true as const, first_name: 'Carica Qui', username: 'CaricaQuiBot', can_join_groups: false,
  can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false,
  has_topics_enabled: false, allows_users_to_create_topics: false,
};

type Call = { method: string; payload: Record<string, unknown> };
let calls: Call[];
let db: LocalDb;
let updateId = 0;

function bot() {
  const b = createBot({ token: 'x', db, userHashSalt: 'salt', botInfo: BOT_INFO as never });
  b.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    return { ok: true, result: true } as never;
  });
  return b;
}

function message(extra: Record<string, unknown>): Update {
  return { update_id: ++updateId, message: { message_id: updateId, date: 0, chat: CHAT, from: USER, ...extra } } as Update;
}
function callback(data: string): Update {
  return {
    update_id: ++updateId,
    callback_query: { id: String(updateId), from: USER, chat_instance: '1', data, message: { message_id: 1, date: 0, chat: CHAT } },
  } as Update;
}

function addStation(id: number, lat: number, lon: number, connectors: unknown[], name: string | null = `S${id}`) {
  db.raw
    .prepare(
      `INSERT INTO stations (id, name, lat, lon, operator, max_power_kw, connectors, updated_at)
       VALUES (?, ?, ?, ?, 'Ionity', ?, ?, '2026-12-01')`,
    )
    .run(id, name, lat, lon, Math.max(0, ...connectors.map((c) => (c as { powerKw: number }).powerKw ?? 0)) || null, JSON.stringify(connectors));
}

const CCS = { type: 'ccs', powerKw: 150, quantity: 2 };
const T2 = { type: 'type2', powerKw: 22, quantity: 1 };
const HERE = { latitude: 45.0, longitude: 9.0 };

/** HTML of the rich message sent by the call. */
const rich = (c: Call) => String((c.payload.rich_message as { html: string }).html);

beforeEach(() => {
  calls = [];
  db = LocalDb.memory();
});

describe('bot', () => {
  it('answers /start with the welcome, the credits and the fixed keyboard', async () => {
    await bot().handleUpdate(message({ text: '/start', entities: [{ type: 'bot_command', offset: 0, length: 6 }] }));
    expect(calls).toHaveLength(1);
    const { method, payload } = calls[0];
    expect(method).toBe('sendRichMessage');
    expect(rich(calls[0])).toContain('<footer>Creato da <b>Emanuele Tech</b>');
    const kb = payload.reply_markup as { keyboard: Array<Array<{ text: string; request_location?: boolean }>>; is_persistent: boolean };
    expect(kb.is_persistent).toBe(true);
    expect(kb.keyboard[0][0]).toEqual({ text: '📍 Colonnine vicine', request_location: true });
    expect(kb.keyboard[1].map((b) => b.text)).toEqual(['🗺️ Mappa', '⚙️ Filtri', 'ℹ️ Aiuto']);
  });

  it('opens the Mini App from the map button when a URL is configured', () => {
    const kb = mainKeyboard('https://example.org/app');
    expect(kb.keyboard[1][0]).toEqual({ text: '🗺️ Mappa', web_app: { url: 'https://example.org/app' } });
  });

  it('points free text to the buttons and ignores groups', async () => {
    await bot().handleUpdate(message({ text: 'ciao' }));
    expect(calls[0].payload.text).toBe('Usa i tasti qui sotto 👇');
    calls = [];
    await bot().handleUpdate({ update_id: ++updateId, message: { message_id: 9, date: 0, chat: { id: -5, type: 'group', title: 'G' }, from: USER, text: 'ciao' } } as Update);
    expect(calls).toHaveLength(0);
  });

  it('lists the 5 nearest stations as cards with navigation buttons and "Altre 5"', async () => {
    for (let i = 1; i <= 7; i++) addStation(i, 45 + i * 0.001, 9, [CCS]); // ~111 m apart
    addStation(99, 46.5, 9, [CCS]); // 166 km away: never listed
    await bot().handleUpdate(message({ location: HERE }));
    expect(calls[0].method).toBe('sendRichMessage');
    const html = rich(calls[0]);
    expect(html).toContain('<h2>📍 Colonnine vicine</h2>');
    expect(html).toContain('<h3>1 · S1</h3>');
    expect(html).toContain('<tr><td>📏 Distanza</td><td align="right"><b>110 m</b></td></tr>');
    expect(html).toContain('<tr><td>⚡ Potenza max</td><td align="right"><b>150 kW</b></td></tr>');
    expect(html).toContain('<tr><td>🔌 Prese</td><td align="right">CCS ×2 · 150 kW</td></tr>');
    expect(html).toContain('<tr><td>🏢 Gestore</td><td align="right">Ionity</td></tr>');
    expect(html).toContain('❔ nessuna segnalazione recente');
    expect(html).toContain('<tg-button type="callback_data" style="primary" data="nav:1">🧭 Naviga</tg-button>');
    expect(html).toContain('<tg-button type="callback_data" data="more:45.0000:9.0000:5">➕ Altre 5</tg-button>');
    expect(html).toContain('<footer>Dati: <a href="https://openchargemap.org">Open Charge Map</a>');
    expect(html).not.toContain('S6');

    calls = [];
    await bot().handleUpdate(callback('more:45.0000:9.0000:5'));
    const more = rich(calls.find((c) => c.method === 'sendRichMessage')!);
    expect(more).toContain('Altre colonnine (6–7)');
    expect(more).toContain('<h3>7 · S7</h3>');
    expect(more).not.toContain('Altre 5'); // no more pages
  });

  it('widens the search radius when nothing is close', async () => {
    addStation(1, 45.3, 9, [CCS]); // ~33 km
    await bot().handleUpdate(message({ location: HERE }));
    expect(rich(calls[0])).toContain('33,4 km');
  });

  it('shows the last valid report and lets "occupied" expire', async () => {
    addStation(1, 45.001, 9, [CCS]);
    addStation(2, 45.002, 9, [CCS]);
    const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
    const report = db.raw.prepare("INSERT INTO reports (station_id, user_hash, type, created_at) VALUES (?, 'u', ?, ?)");
    report.run(1, 'working', ago(50));
    report.run(1, 'occupied', ago(3)); // expired: back to "working"
    report.run(2, 'broken', ago(1));
    await bot().handleUpdate(message({ location: HERE }));
    const text = rich(calls[0]);
    expect(text).toMatch(/1 · S1[\s\S]*✅ funziona · 2 giorni fa[\s\S]*2 · S2/);
    expect(text).toMatch(/2 · S2[\s\S]*❌ guasta · un'ora fa/);
  });

  it('toggles filters, saves them per user and applies them to the search', async () => {
    addStation(1, 45.001, 9, [T2]);
    addStation(2, 45.002, 9, [CCS]);
    await bot().handleUpdate(message({ text: '⚙️ Filtri' }));
    type Btn = { text: string; style?: string; callback_data: string };
    const first = (calls[0].payload.reply_markup as { inline_keyboard: Btn[][] }).inline_keyboard;
    expect(first[0][1]).toEqual({ text: 'DC >22 kW', callback_data: 'f:dc' });
    expect(first[3][0]).toEqual({ text: '✅ Fatto', callback_data: 'f:done', style: 'primary' });

    calls = [];
    await bot().handleUpdate(callback('f:dc'));
    const edit = calls.find((c) => c.method === 'editMessageReplyMarkup')!;
    expect((edit.payload.reply_markup as { inline_keyboard: Btn[][] }).inline_keyboard[0][1]).toEqual({
      text: '✓ DC >22 kW', callback_data: 'f:dc', style: 'success',
    });
    const saved = db.raw.prepare('SELECT user_hash, filters FROM users').all();
    expect(saved).toHaveLength(1);
    expect(saved[0].user_hash).not.toContain('42'); // salted hash, never the id
    expect(JSON.parse(String(saved[0].filters))).toEqual({ power: ['dc'], connectors: [], onlyWorking: false });

    calls = [];
    await bot().handleUpdate(callback('f:done'));
    const done = calls.find((c) => c.method === 'editMessageText')!;
    expect(done.payload.text).toContain('Filtri salvati</b>: DC >22 kW');
    expect(done.payload.reply_markup).toBeUndefined(); // the menu closes

    calls = [];
    await bot().handleUpdate(message({ location: HERE }));
    const text = rich(calls[0]);
    expect(text).toContain('⚙️ Filtri: DC >22 kW');
    expect(text).toContain('1 · S2');
    expect(text).not.toContain('S1');
  });

  it('opens the navigation card with a map and one button per app', async () => {
    addStation(1, 45.001, 9.002, [CCS], 'Ionity <Test>');
    await bot().handleUpdate(callback('nav:1'));
    const html = rich(calls.find((c) => c.method === 'sendRichMessage')!);
    expect(html).toContain('<h3>🧭 Ionity &lt;Test&gt;</h3>');
    expect(html).toContain('<tg-map lat="45.001" long="9.002" zoom="16"/>');
    expect([...html.matchAll(/url="([^"]+)"/g)].map((m) => m[1])).toEqual([
      'https://maps.apple.com/?daddr=45.001,9.002&amp;dirflg=d',
      'https://www.google.com/maps/dir/?api=1&amp;destination=45.001,9.002&amp;travelmode=driving',
      'https://waze.com/ul?ll=45.001,9.002&amp;navigate=yes',
    ]);
  });

  it('handles a station removed in the meantime', async () => {
    await bot().handleUpdate(callback('nav:123'));
    expect(calls[0]).toMatchObject({ method: 'answerCallbackQuery', payload: { text: 'Questa colonnina non è più disponibile.' } });
  });
});

describe('toggleFilter', () => {
  it('toggles each group', () => {
    const f = toggleFilter(toggleFilter(toggleFilter(NO_FILTERS, 'hpc'), 'ccs'), 'ok');
    expect(f).toEqual({ power: ['hpc'], connectors: ['ccs'], onlyWorking: true });
    expect(toggleFilter(f, 'hpc').power).toEqual([]);
  });
});
