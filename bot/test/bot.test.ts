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

beforeEach(() => {
  calls = [];
  db = LocalDb.memory();
});

describe('bot', () => {
  it('answers /start with the welcome, the credits and the fixed keyboard', async () => {
    await bot().handleUpdate(message({ text: '/start', entities: [{ type: 'bot_command', offset: 0, length: 6 }] }));
    expect(calls).toHaveLength(1);
    const { method, payload } = calls[0];
    expect(method).toBe('sendMessage');
    expect(payload.text).toContain('Creato da <b>Emanuele Tech</b>');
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

  it('lists the 5 nearest stations with navigation buttons and "Altre 5"', async () => {
    for (let i = 1; i <= 7; i++) addStation(i, 45 + i * 0.001, 9, [CCS]); // ~111 m apart
    addStation(99, 46.5, 9, [CCS]); // 166 km away: never listed
    await bot().handleUpdate(message({ location: HERE }));
    const { payload } = calls[0];
    const text = String(payload.text);
    expect(text).toContain('<b>1. S1</b>');
    expect(text).toContain('📏 110 m · ⚡ 150 kW · Ionity');
    expect(text).toContain('🔌 CCS ×2 · 150 kW');
    expect(text).toContain('❔ nessuna segnalazione recente');
    expect(text).not.toContain('S6');
    const rows = (payload.reply_markup as { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> }).inline_keyboard;
    expect(rows[0].map((b) => b.callback_data)).toEqual(['nav:1', 'nav:2', 'nav:3', 'nav:4', 'nav:5']);
    expect(rows[1][0]).toEqual({ text: '➕ Altre 5', callback_data: 'more:45.0000:9.0000:5' });

    calls = [];
    await bot().handleUpdate(callback('more:45.0000:9.0000:5'));
    const more = calls.find((c) => c.method === 'sendMessage')!.payload;
    expect(String(more.text)).toContain('Altre colonnine</b> (6–7)');
    expect(String(more.text)).toContain('<b>7. S7</b>');
    expect((more.reply_markup as { inline_keyboard: unknown[][] }).inline_keyboard).toHaveLength(1); // no more pages
  });

  it('widens the search radius when nothing is close', async () => {
    addStation(1, 45.3, 9, [CCS]); // ~33 km
    await bot().handleUpdate(message({ location: HERE }));
    expect(String(calls[0].payload.text)).toContain('33,4 km');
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
    const text = String(calls[0].payload.text);
    expect(text).toMatch(/1\. S1[\s\S]*✅ funziona · 2 giorni fa/);
    expect(text).toMatch(/2\. S2[\s\S]*❌ guasta · un'ora fa/);
  });

  it('toggles filters, saves them per user and applies them to the search', async () => {
    addStation(1, 45.001, 9, [T2]);
    addStation(2, 45.002, 9, [CCS]);
    await bot().handleUpdate(message({ text: '⚙️ Filtri' }));
    expect((calls[0].payload.reply_markup as { inline_keyboard: Array<Array<{ text: string }>> }).inline_keyboard[0][1].text).toBe('DC >22 kW');

    calls = [];
    await bot().handleUpdate(callback('f:dc'));
    const edit = calls.find((c) => c.method === 'editMessageReplyMarkup')!;
    expect((edit.payload.reply_markup as { inline_keyboard: Array<Array<{ text: string }>> }).inline_keyboard[0][1].text).toBe('✓ DC >22 kW');
    const saved = db.raw.prepare('SELECT user_hash, filters FROM users').all();
    expect(saved).toHaveLength(1);
    expect(saved[0].user_hash).not.toContain('42'); // salted hash, never the id
    expect(JSON.parse(String(saved[0].filters))).toEqual({ power: ['dc'], connectors: [], onlyWorking: false });

    calls = [];
    await bot().handleUpdate(message({ location: HERE }));
    const text = String(calls[0].payload.text);
    expect(text).toContain('⚙️ Filtri: DC >22 kW');
    expect(text).toContain('1. S2');
    expect(text).not.toContain('S1');
  });

  it('opens the navigation choice for a station', async () => {
    addStation(1, 45.001, 9.002, [CCS], 'Ionity <Test>');
    await bot().handleUpdate(callback('nav:1'));
    const msg = calls.find((c) => c.method === 'sendMessage')!.payload;
    expect(msg.text).toContain('Ionity &lt;Test&gt;');
    const urls = (msg.reply_markup as { inline_keyboard: Array<Array<{ url: string }>> }).inline_keyboard[0].map((b) => b.url);
    expect(urls).toEqual([
      'https://maps.apple.com/?daddr=45.001,9.002&dirflg=d',
      'https://www.google.com/maps/dir/?api=1&destination=45.001,9.002&travelmode=driving',
      'https://waze.com/ul?ll=45.001,9.002&navigate=yes',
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
