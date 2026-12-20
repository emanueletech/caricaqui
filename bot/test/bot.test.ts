// Bot handlers driven with fake updates; Telegram API calls are captured, not sent.
import type { Update } from 'grammy/types';
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalDb } from '../../shared/d1-local.ts';
import { createBot, mainKeyboard, toggleFilter } from '../src/bot.ts';
import { loadStats, romeDay, touchUser } from '../src/users.ts';
import { publicSupporters } from '../src/supporters.ts';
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

function bot(adminId?: number) {
  const b = createBot({ token: 'x', db, userHashSalt: 'salt', botInfo: BOT_INFO as never, adminId });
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

  it('answers the map button with an inline Mini App button, which gets initData', async () => {
    const b = createBot({ token: 'x', db, userHashSalt: 'salt', botInfo: BOT_INFO as never, miniAppUrl: 'https://example.org/app' });
    b.api.config.use(async (_prev, method, payload) => {
      calls.push({ method, payload: payload as Record<string, unknown> });
      return { ok: true, result: true } as never;
    });
    const inline = { inline_keyboard: [[{ text: '🗺️ Apri la mappa', web_app: { url: 'https://example.org/app' } }]] };
    expect(mainKeyboard().keyboard[1][0]).toEqual({ text: '🗺️ Mappa' });
    await b.handleUpdate(message({ text: '🗺️ Mappa' }));
    expect(calls.map((c) => c.payload.reply_markup)).toEqual([inline]);
    // From an old web_app keyboard button the Mini App sends data back: new keyboard, then the button.
    calls = [];
    await b.handleUpdate(message({ web_app_data: { data: 'open_map', button_text: '🗺️ Mappa' } }));
    expect((calls[0].payload.reply_markup as { keyboard: unknown[][] }).keyboard[1][0]).toEqual({ text: '🗺️ Mappa' });
    expect(calls[1].payload.reply_markup).toEqual(inline);
  });

  it('points free text to the buttons and ignores groups', async () => {
    await bot().handleUpdate(message({ text: 'ciao' }));
    expect(calls[0].payload.text).toBe('Usa i tasti qui sotto 👇');
    calls = [];
    await bot().handleUpdate({ update_id: ++updateId, message: { message_id: 9, date: 0, chat: { id: -5, type: 'group', title: 'G' }, from: USER, text: 'ciao' } } as Update);
    expect(calls).toHaveLength(0);
  });

  it('shows one station at a time and moves with the arrows in the same message', async () => {
    for (let i = 1; i <= 3; i++) addStation(i, 45 + i * 0.001, 9, [CCS]); // ~111 m apart
    addStation(99, 46.5, 9, [CCS]); // 166 km away: never listed
    await bot().handleUpdate(message({ location: HERE }));
    expect(calls[0].method).toBe('sendRichMessage');
    const html = rich(calls[0]);
    expect(html).toContain('<p><i>📍 La più vicina</i></p>');
    expect(html).toContain('<h3>S1</h3>');
    expect(html).toContain('<p>📏 <b>110 m</b> · ⚡ <b>150 kW</b> · 🔌 CCS</p>');
    expect(html).toContain('<p>📍 Ionity</p>');
    expect(html).toContain('❔ Nessuna segnalazione');
    expect(html).toContain('style="primary" data="nav:1">🧭 Naviga</tg-button>');
    expect(html).toContain('data="rep:1:45.0000:9.0000:0">⚠️ Segnala</tg-button>');
    expect(html).toContain('data="p:45.0000:9.0000:1">Successiva ▶️</tg-button>');
    expect(html).not.toContain('Precedente');
    expect(html).toContain('<footer>Dati: <a href="https://openchargemap.org">Open Charge Map</a>');
    expect(html).not.toContain('S2');

    const page = async (data: string) => {
      calls = [];
      await bot().handleUpdate(callback(data));
      return rich(calls.find((c) => c.method === 'editMessageText')!);
    };
    const second = await page('p:45.0000:9.0000:1');
    expect(second).toContain('2ª più vicina');
    expect(second).toContain('<h3>S2</h3>');
    expect(second).toContain('data="p:45.0000:9.0000:0">◀️ Precedente');
    expect(second).toContain('data="p:45.0000:9.0000:2">Successiva ▶️');
    const last = await page('p:45.0000:9.0000:2');
    expect(last).toContain('<h3>S3</h3>');
    expect(last).not.toContain('Successiva');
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
    expect(text).toMatch(/S1[\s\S]*✅ Funziona · 2 giorni fa/);
    calls = [];
    await bot().handleUpdate(callback('p:45.0000:9.0000:1'));
    expect(rich(calls.find((c) => c.method === 'editMessageText')!)).toMatch(/S2[\s\S]*❌ Guasta · un'ora fa/);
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
    expect(text).toContain('⚙️ DC >22 kW');
    expect(text).toContain('<h3>S2</h3>');
    expect(text).not.toContain('S1');
  });

  it('opens the navigation card with a map and one button per app', async () => {
    addStation(1, 45.001, 9.002, [CCS], 'Ionity <Test>');
    await bot().handleUpdate(callback('nav:1'));
    const html = rich(calls.find((c) => c.method === 'sendRichMessage')!);
    expect(html).toContain('<h4>🧭 Ionity &lt;Test&gt;</h4>');
    expect(html).toContain('<tg-map lat="45.001" long="9.002" zoom="16"/>');
    expect([...html.matchAll(/url="([^"]+)"/g)].map((m) => m[1])).toEqual([
      'https://maps.apple.com/?daddr=45.001,9.002&amp;dirflg=d',
      'https://www.google.com/maps/dir/?api=1&amp;destination=45.001,9.002&amp;travelmode=driving',
      'https://waze.com/ul?ll=45.001,9.002&amp;navigate=yes',
    ]);
  });

  it('reports a station in place of the card, then shows the card again with the new status', async () => {
    addStation(1, 45.001, 9, [CCS]);
    const edited = async (data: string) => {
      calls = [];
      await bot().handleUpdate(callback(data));
      return calls;
    };
    const menuCalls = await edited('rep:1:45.0000:9.0000:0');
    const menu = rich(menuCalls.find((c) => c.method === 'editMessageText')!);
    expect(menu).toContain('<h3>⚠️ Segnala</h3>');
    expect(menu).not.toContain('S1'); // station data replaced by the options
    expect(menu).toContain('style="danger" data="r:1:b:45.0000:9.0000:0">❌ Guasta</tg-button>');
    expect(menu).toContain('data="r:1:p:45.0000:9.0000:0">🟠 Funziona in parte</tg-button>');
    expect(menu).toContain('data="p:45.0000:9.0000:0">↩️ Annulla</tg-button>');

    const saved = await edited('r:1:b:45.0000:9.0000:0');
    expect(saved[0]).toMatchObject({ method: 'answerCallbackQuery', payload: { text: 'Segnalazione registrata, grazie!' } });
    const card = rich(saved.find((c) => c.method === 'editMessageText')!);
    expect(card).toContain('<h3>S1</h3>');
    expect(card).toContain('❌ Guasta · adesso');
    const rows = db.raw.prepare('SELECT station_id, type, user_hash FROM reports').all();
    expect(rows).toEqual([{ station_id: 1, type: 'broken', user_hash: expect.not.stringContaining('42') }]);
  });

  it('records a partly working station', async () => {
    addStation(1, 45.0, 9.0, [CCS, T2]);
    await bot().handleUpdate(callback('r:1:p:45.0000:9.0000:0'));
    expect(db.raw.prepare('SELECT type FROM reports').all()).toEqual([{ type: 'partial' }]);
    expect(rich(calls.find((c) => c.method === 'editMessageText')!)).toContain('🟠 Funziona in parte · adesso');
  });

  it('limits reports to one per station every 6 hours and 30 a day', async () => {
    for (let i = 1; i <= 31; i++) addStation(i, 45 + i * 0.001, 9, [CCS]);
    await bot().handleUpdate(callback('r:1:w:45.0000:9.0000:0'));
    calls = [];
    await bot().handleUpdate(callback('r:1:o:45.0000:9.0000:0'));
    expect(calls[0]).toMatchObject({ payload: { text: 'Hai già segnalato questa colonnina nelle ultime 6 ore.', show_alert: true } });
    for (let i = 2; i <= 30; i++) await bot().handleUpdate(callback(`r:${i}:w:45.0000:9.0000:0`));
    calls = [];
    await bot().handleUpdate(callback('r:31:w:45.0000:9.0000:0'));
    expect(calls[0].payload.text).toContain('limite di 30 segnalazioni');
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM reports').get()).toEqual({ n: 30 });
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

describe('statistics', () => {
  it('counts every user once a day, by hash only', async () => {
    const b = bot();
    await b.handleUpdate(message({ text: 'ciao' }));
    await b.handleUpdate(message({ text: 'ciao' }));
    const rows = db.raw.prepare('SELECT user_hash, last_seen FROM users').all() as Array<{ user_hash: string; last_seen: string }>;
    expect(rows).toEqual([{ user_hash: expect.stringMatching(/^[0-9a-f]{64}$/), last_seen: romeDay(new Date()) }]);
  });

  it('shows the statistics button and answers it only for the admin', async () => {
    await bot(42).handleUpdate(message({ text: '/start', entities: [{ type: 'bot_command', offset: 0, length: 6 }] }));
    const kb = calls[0].payload.reply_markup as { keyboard: Array<Array<{ text: string }>> };
    expect(kb.keyboard[2]).toEqual([{ text: '📊 Statistiche' }]);
    calls = [];
    await bot(42).handleUpdate(message({ text: '📊 Statistiche' }));
    expect(String(calls[0].payload.text)).toContain('👥 Utenti: <b>1</b>');

    calls = [];
    await bot(7).handleUpdate(message({ text: '📊 Statistiche' }));
    expect(calls[0].payload.text).toBe('Usa i tasti qui sotto 👇');
    expect((calls[0].payload.reply_markup as { keyboard: unknown[][] }).keyboard).toHaveLength(2);
  });

  it('counts active users by day in Italy and recent reports', async () => {
    const now = new Date('2026-12-20T23:30:00Z'); // already 21 December in Italy
    const day = (d: number) => new Date(now.getTime() - d * 86_400_000);
    await touchUser(db, 'a', now);
    await touchUser(db, 'b', day(3));
    await touchUser(db, 'c', day(20));
    await touchUser(db, 'd', day(40));
    db.raw.prepare("INSERT INTO stations (id, lat, lon, updated_at) VALUES (1, 45, 9, '2026-12-01')").run();
    for (const [d, user] of [[1, 'a'], [10, 'b']] as const) {
      db.raw.prepare("INSERT INTO reports (station_id, user_hash, type, created_at) VALUES (1, ?, 'working', ?)").run(user, day(d).toISOString());
    }
    expect(romeDay(now)).toBe('2026-12-21');
    expect(await loadStats(db, now)).toEqual({ users: 4, newUsers7: 2, active1: 1, active7: 2, active30: 3, reports: 2, reports7: 1, tips: 0, stars: 0 });
  });
});

describe('coffee in Stars', () => {
  const command = (text: string) => message({ text, entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] });
  const preCheckout = (amount: number, payload = 'tip'): Update =>
    ({ update_id: ++updateId, pre_checkout_query: { id: 'q', from: USER, currency: 'XTR', total_amount: amount, invoice_payload: payload } }) as Update;
  const paid = (amount: number, charge: string, from: Record<string, unknown> = USER) =>
    ({
      update_id: ++updateId,
      message: {
        message_id: updateId, date: 0, chat: CHAT, from,
        successful_payment: { currency: 'XTR', total_amount: amount, invoice_payload: 'tip', telegram_payment_charge_id: charge, provider_payment_charge_id: '' },
      },
    }) as unknown as Update;

  it('links the coffee from the help and offers the amounts', async () => {
    await bot().handleUpdate(message({ text: 'ℹ️ Aiuto' }));
    expect(rich(calls[0])).toContain('href="https://t.me/CaricaQuiBot?start=caffe"');
    calls = [];
    await bot().handleUpdate(command('/start caffe'));
    const kb = calls[0].payload.reply_markup as { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> };
    expect(kb.inline_keyboard[0].map((b) => b.callback_data)).toEqual(['tip:50', 'tip:100', 'tip:250', 'tip:500']);
    calls = [];
    await bot().handleUpdate(callback('tip:100'));
    const invoice = calls.find((c) => c.method === 'sendInvoice')!;
    expect(invoice.payload).toMatchObject({ currency: 'XTR', payload: 'tip', prices: [{ label: 'Un caffè per Carica Qui', amount: 100 }] });
    calls = [];
    await bot().handleUpdate(callback('tip:7'));
    expect(calls.some((c) => c.method === 'sendInvoice')).toBe(false);
  });

  it('accepts only coffee payments at checkout', async () => {
    await bot().handleUpdate(preCheckout(250));
    expect(calls[0]).toMatchObject({ method: 'answerPreCheckoutQuery', payload: { ok: true } });
    calls = [];
    await bot().handleUpdate(preCheckout(3));
    expect(calls[0].payload).toMatchObject({ ok: false, error_message: expect.any(String) });
  });

  it('records the coffee by hash, asks once whether to be listed and lists only on yes', async () => {
    await bot().handleUpdate(paid(100, 'c1', { ...USER, username: 'tester' }));
    expect(calls.map((c) => c.payload.text)).toEqual([expect.stringContaining('Grazie del caffè'), expect.stringContaining('sostenitori')]);
    const choices = (calls[1].payload.reply_markup as { inline_keyboard: Array<Array<{ callback_data: string }>> }).inline_keyboard.flat();
    expect(choices.map((c) => c.callback_data)).toEqual(['pub:u', 'pub:n', 'pub:no']);
    expect(db.raw.prepare('SELECT user_hash FROM star_payments').all()).toEqual([{ user_hash: expect.stringMatching(/^[0-9a-f]{64}$/) }]);
    // Hidden until they answer.
    expect(await publicSupporters(db)).toEqual({ listed: [], others: 1 });

    calls = [];
    await bot().handleUpdate(paid(250, 'c2'));
    await bot().handleUpdate(paid(250, 'c2')); // resent by Telegram: counted once
    expect(calls.filter((c) => String(c.payload.text).includes('sostenitori'))).toHaveLength(0);

    await bot().handleUpdate(callback('pub:n'));
    expect(await publicSupporters(db)).toEqual({ listed: [{ name: 'Test', tier: 'gold' }], others: 0 });
    await bot().handleUpdate(callback('pub:no'));
    expect(await publicSupporters(db)).toEqual({ listed: [], others: 1 });
  });

  it('refunds a coffee from /paysupport with the id of that request only', async () => {
    await bot().handleUpdate(paid(500, 'charge-1'));
    calls = [];
    await bot().handleUpdate(command('/paysupport'));
    const [button] = (calls[0].payload.reply_markup as { inline_keyboard: Array<Array<{ callback_data: string }>> }).inline_keyboard[0];
    calls = [];
    await bot().handleUpdate(callback(button.callback_data));
    expect(calls.find((c) => c.method === 'refundStarPayment')!.payload).toEqual({ user_id: 42, telegram_payment_charge_id: 'charge-1' });
    expect(await publicSupporters(db)).toEqual({ listed: [], others: 0 });
    calls = [];
    await bot().handleUpdate(command('/paysupport'));
    expect(String(calls[0].payload.text)).toContain('Non risultano caffè');
  });
});
