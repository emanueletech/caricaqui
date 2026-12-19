// Bot handlers: buttons only (SPEC §2). Private chats only.
import { Bot, type BotConfig as GrammyConfig, type Context, InlineKeyboard, Keyboard } from 'grammy';
import type { Db } from '../../shared/db.ts';
import type { ConnectorFilter, Filters, PowerClass } from '../../shared/stations.ts';
import { findNearby, getStation } from './nearby.ts';
import {
  BUTTONS, CONNECTOR_LABELS, FILTERS_INTRO, formatNearby, HELP, MAP_SOON, navigationLinks, noResults, ONLY_WORKING_LABEL,
  POWER_LABELS, STATION_GONE, stationTitle, USE_BUTTONS, WELCOME,
} from './texts.ts';
import { loadFilters, saveFilters, userHash } from './users.ts';

export interface BotConfig {
  token: string;
  db: Db;
  userHashSalt: string;
  /** Mini App URL (phase 3); without it the map button says the map is coming. */
  miniAppUrl?: string;
  botInfo?: GrammyConfig<Context>['botInfo'];
}

const html = { parse_mode: 'HTML', link_preview_options: { is_disabled: true } } as const;

export function mainKeyboard(miniAppUrl?: string): Keyboard {
  const kb = new Keyboard().requestLocation(BUTTONS.nearby).row();
  if (miniAppUrl) kb.webApp(BUTTONS.map, miniAppUrl);
  else kb.text(BUTTONS.map);
  return kb.text(BUTTONS.filters).text(BUTTONS.help).resized().persistent();
}

export function filtersKeyboard(f: Filters): InlineKeyboard {
  const mark = (on: boolean, label: string) => (on ? `✓ ${label}` : label);
  const kb = new InlineKeyboard();
  for (const p of Object.keys(POWER_LABELS) as PowerClass[]) kb.text(mark(f.power.includes(p), POWER_LABELS[p]), `f:${p}`);
  kb.row();
  for (const c of ['type2', 'ccs', 'chademo'] as ConnectorFilter[]) kb.text(mark(f.connectors.includes(c), CONNECTOR_LABELS[c]), `f:${c}`);
  return kb.row().text(mark(f.onlyWorking, ONLY_WORKING_LABEL), 'f:ok');
}

export function toggleFilter(f: Filters, key: string): Filters {
  const toggle = <T>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  if (key === 'ok') return { ...f, onlyWorking: !f.onlyWorking };
  if (key === 'ac' || key === 'dc' || key === 'hpc') return { ...f, power: toggle(f.power, key) };
  if (key === 'type2' || key === 'ccs' || key === 'chademo') return { ...f, connectors: toggle(f.connectors, key) };
  return f;
}

/** Coordinates in callback data are rounded to ~10 m (callback data is limited to 64 bytes). */
const coord = (v: number) => v.toFixed(4);

export function createBot(config: BotConfig): Bot {
  const { db } = config;
  const bot = new Bot(config.token, { botInfo: config.botInfo });
  const keyboard = mainKeyboard(config.miniAppUrl);
  const hashOf = (ctx: Context) => userHash(ctx.from!.id, config.userHashSalt);

  bot.use(async (ctx, next) => {
    if (ctx.chat?.type === 'private' || (ctx.callbackQuery && !ctx.chat)) await next();
  });

  async function sendNearby(ctx: Context, lat: number, lon: number, offset: number) {
    const filters = await loadFilters(db, await hashOf(ctx));
    const { stations, hasMore, radiusKm } = await findNearby(db, lat, lon, filters, offset);
    if (stations.length === 0) {
      await ctx.reply(noResults(offset, radiusKm, filters), { ...html, reply_markup: keyboard });
      return;
    }
    const kb = new InlineKeyboard();
    stations.forEach((s, i) => kb.text(`🧭 ${offset + i + 1}`, `nav:${s.id}`));
    if (hasMore) kb.row().text('➕ Altre 5', `more:${coord(lat)}:${coord(lon)}:${offset + stations.length}`);
    await ctx.reply(formatNearby(stations, offset, filters), { ...html, reply_markup: kb });
  }

  bot.command('start', (ctx) => ctx.reply(WELCOME, { ...html, reply_markup: keyboard }));
  bot.hears(BUTTONS.help, (ctx) => ctx.reply(HELP, { ...html, reply_markup: keyboard }));
  bot.hears(BUTTONS.map, (ctx) => ctx.reply(MAP_SOON, { ...html, reply_markup: keyboard }));
  bot.hears(BUTTONS.filters, async (ctx) => {
    const filters = await loadFilters(db, await hashOf(ctx));
    await ctx.reply(FILTERS_INTRO, { ...html, reply_markup: filtersKeyboard(filters) });
  });

  // The location is used for this search only and never stored (SPEC §7).
  bot.on('message:location', (ctx) => sendNearby(ctx, ctx.msg.location.latitude, ctx.msg.location.longitude, 0));

  bot.callbackQuery(/^more:(-?\d+\.\d+):(-?\d+\.\d+):(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const [, lat, lon, offset] = ctx.match;
    await sendNearby(ctx, Number(lat), Number(lon), Number(offset));
  });

  bot.callbackQuery(/^nav:(\d+)$/, async (ctx) => {
    const station = await getStation(db, Number(ctx.match[1]));
    if (!station) {
      await ctx.answerCallbackQuery({ text: STATION_GONE });
      return;
    }
    await ctx.answerCallbackQuery();
    const links = navigationLinks(station.lat, station.lon);
    await ctx.reply(`🧭 <b>${stationTitle(station)}</b>\nCon quale app vuoi navigare?`, {
      ...html,
      reply_markup: new InlineKeyboard().url('Apple Maps', links.apple).url('Google Maps', links.google).url('Waze', links.waze),
    });
  });

  bot.callbackQuery(/^f:(ac|dc|hpc|type2|ccs|chademo|ok)$/, async (ctx) => {
    const hash = await hashOf(ctx);
    const filters = toggleFilter(await loadFilters(db, hash), ctx.match[1]);
    await saveFilters(db, hash, filters);
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup({ reply_markup: filtersKeyboard(filters) });
  });

  bot.on('callback_query', (ctx) => ctx.answerCallbackQuery());
  bot.on('message', (ctx) => ctx.reply(USE_BUTTONS, { reply_markup: keyboard }));

  bot.catch((err) => {
    // No user data in logs (SPEC §7): only the error.
    console.error('bot error', err.error instanceof Error ? err.error.message : String(err.error));
  });
  return bot;
}
