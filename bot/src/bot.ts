// Bot handlers: buttons only (SPEC §2). Private chats only.
import { Bot, type BotConfig as GrammyConfig, type Context, InlineKeyboard, Keyboard } from 'grammy';
import type { Db } from '../../shared/db.ts';
import type { ConnectorFilter, Filters, PowerClass } from '../../shared/stations.ts';
import { findNearby, getStation } from './nearby.ts';
import {
  BUTTONS, CONNECTOR_LABELS, FILTERS_DONE_BUTTON, FILTERS_INTRO, filtersSaved, formatNavigation, formatNearby, formatReportMenu,
  formatReportSaved, HELP, MAP_SOON, noResults, ONLY_WORKING_LABEL, POWER_LABELS, REPORT_DAILY_LIMIT, REPORT_THANKS, REPORT_TOO_SOON,
  STATION_GONE, USE_BUTTONS, WELCOME,
} from './texts.ts';
import { addReport, recentReports, REPORT_CODES } from './reports.ts';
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

/** Active filters are green with a check mark. */
export function filtersKeyboard(f: Filters): InlineKeyboard {
  const kb = new InlineKeyboard();
  const toggle = (on: boolean, label: string, data: string) => {
    kb.text(on ? `✓ ${label}` : label, data);
    if (on) kb.success();
  };
  for (const p of Object.keys(POWER_LABELS) as PowerClass[]) toggle(f.power.includes(p), POWER_LABELS[p], `f:${p}`);
  kb.row();
  for (const c of ['type2', 'ccs', 'chademo'] as ConnectorFilter[]) toggle(f.connectors.includes(c), CONNECTOR_LABELS[c], `f:${c}`);
  kb.row();
  toggle(f.onlyWorking, ONLY_WORKING_LABEL, 'f:ok');
  return kb.row().text(FILTERS_DONE_BUTTON, 'f:done').primary();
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
    const more = hasMore ? `more:${coord(lat)}:${coord(lon)}:${offset + stations.length}` : null;
    await ctx.replyWithRichMessage({ html: formatNearby(stations, offset, filters, more), skip_entity_detection: true });
  }

  bot.command('start', (ctx) => ctx.replyWithRichMessage({ html: WELCOME }, { reply_markup: keyboard }));
  bot.hears(BUTTONS.help, (ctx) => ctx.replyWithRichMessage({ html: HELP }, { reply_markup: keyboard }));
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
    await ctx.replyWithRichMessage({ html: formatNavigation(station), skip_entity_detection: true });
  });

  bot.callbackQuery(/^rep:(\d+)$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const station = await getStation(db, id);
    if (!station) {
      await ctx.answerCallbackQuery({ text: STATION_GONE });
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.replyWithRichMessage({ html: formatReportMenu(station, await recentReports(db, id)), skip_entity_detection: true });
  });

  bot.callbackQuery(/^r:(\d+):([wbno])$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    if (!(await getStation(db, id))) {
      await ctx.answerCallbackQuery({ text: STATION_GONE });
      return;
    }
    const result = await addReport(db, id, await hashOf(ctx), REPORT_CODES[ctx.match[2]]);
    if (result !== 'ok') {
      await ctx.answerCallbackQuery({ text: result === 'too_soon' ? REPORT_TOO_SOON : REPORT_DAILY_LIMIT, show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery({ text: REPORT_THANKS });
    const station = (await getStation(db, id))!;
    await ctx.editMessageText({ html: formatReportSaved(station, await recentReports(db, id)), skip_entity_detection: true });
  });

  bot.callbackQuery('f:done', async (ctx) => {
    const filters = await loadFilters(db, await hashOf(ctx));
    await ctx.answerCallbackQuery({ text: 'Filtri salvati' });
    await ctx.editMessageText(filtersSaved(filters), html);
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
