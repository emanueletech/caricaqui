// Bot handlers: buttons only. Private chats only.
import { Bot, type BotConfig as GrammyConfig, type Context, InlineKeyboard, Keyboard } from 'grammy';
import type { Db } from '../../shared/db.ts';
import type { ConnectorFilter, Filters, PowerClass } from '../../shared/stations.ts';
import { findNearby, getStation } from './nearby.ts';
import {
  BUTTONS, CONNECTOR_LABELS, FILTERS_DONE_BUTTON, FILTERS_INTRO, filtersSaved, formatNavigation, formatReportMenu, formatStationCard, formatStats,
  formatHelp, KEYBOARD_UPDATED, MAP_OPEN, MAP_OPEN_BUTTON, MAP_SOON, noResults, ONLY_WORKING_LABEL, POWER_LABELS, REPORT_DAILY_LIMIT, REPORT_THANKS, REPORT_TOO_SOON,
  STATION_GONE, TIP, USE_BUTTONS, WELCOME,
} from './texts.ts';
import { addReport, REPORT_CODES } from './reports.ts';
import {
  claimListingQuestion, isTipAmount, markRefunded, recordTip, refundableTip, refundableTips, setListing, TIP_AMOUNTS, TIP_PAYLOAD,
} from './supporters.ts';
import { loadFilters, loadStats, saveFilters, touchUser, userHash } from './users.ts';

export interface BotConfig {
  token: string;
  db: Db;
  userHashSalt: string;
  /** Mini App URL (phase 3); without it the map button says the map is coming. */
  miniAppUrl?: string;
  /** Telegram id that gets the statistics button. */
  adminId?: number;
  botInfo?: GrammyConfig<Context>['botInfo'];
}

const html = { parse_mode: 'HTML', link_preview_options: { is_disabled: true } } as const;

/**
 * The map button is plain text: a Mini App opened from a reply keyboard button gets no initData
 * (core.telegram.org/bots/webapps), so the API could not know the user. The bot answers it with
 * an inline web_app button, which does get initData.
 */
export function mainKeyboard(admin = false): Keyboard {
  const kb = new Keyboard().requestLocation(BUTTONS.nearby).row().text(BUTTONS.map).text(BUTTONS.filters).text(BUTTONS.help);
  if (admin) kb.row().text(BUTTONS.stats);
  return kb.resized().persistent();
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
  const isAdmin = (ctx: Context) => config.adminId !== undefined && ctx.from?.id === config.adminId;
  const keyboards = { user: mainKeyboard(), admin: mainKeyboard(true) };
  const kb = (ctx: Context) => (isAdmin(ctx) ? keyboards.admin : keyboards.user);
  const hashOf = (ctx: Context) => userHash(ctx.from!.id, config.userHashSalt);

  bot.use(async (ctx, next) => {
    if (!(ctx.chat?.type === 'private' || (ctx.callbackQuery && !ctx.chat) || ctx.preCheckoutQuery)) return;
    // Anonymous activity count; a failed write must not stop the answer.
    if (ctx.from) await touchUser(db, await hashOf(ctx)).catch((e) => console.error('touch error', e instanceof Error ? e.message : String(e)));
    await next();
  });

  /** Shows the station at `index` (by distance): a new message, or the same one edited by the arrows. */
  async function showStation(ctx: Context, lat: number, lon: number, index: number, edit: boolean) {
    const filters = await loadFilters(db, await hashOf(ctx));
    const { stations, hasMore, radiusKm } = await findNearby(db, lat, lon, filters, index);
    const page = (i: number) => `${coord(lat)}:${coord(lon)}:${i}`;
    const html = stations.length
      ? formatStationCard(stations[0], index, filters, {
          here: page(index),
          prev: index > 0 ? `p:${page(index - 1)}` : null,
          next: hasMore ? `p:${page(index + 1)}` : null,
        })
      : `<p>${noResults(index, radiusKm, filters)}</p>`;
    if (edit) await ctx.editMessageText({ html, skip_entity_detection: true });
    else await ctx.replyWithRichMessage({ html, skip_entity_detection: true });
  }

  const tipMenu = (ctx: Context) =>
    ctx.reply(TIP.intro, { ...html, reply_markup: InlineKeyboard.from([TIP_AMOUNTS.map((n) => InlineKeyboard.text(TIP.amount(n), `tip:${n}`))]) });

  // `/start caffe` comes from the coffee link in the help.
  bot.command('start', (ctx) => (ctx.match === 'caffe' ? tipMenu(ctx) : ctx.replyWithRichMessage({ html: WELCOME }, { reply_markup: kb(ctx) })));
  bot.hears(BUTTONS.help, (ctx) => ctx.replyWithRichMessage({ html: formatHelp(ctx.me.username ?? 'CaricaQuiBot') }, { reply_markup: kb(ctx) }));
  // Text button of keyboards sent before the Mini App existed: open the map and refresh the keyboard.
  const openMap = (ctx: Context) =>
    config.miniAppUrl
      ? ctx.reply(MAP_OPEN, { ...html, reply_markup: new InlineKeyboard().webApp(MAP_OPEN_BUTTON, config.miniAppUrl) })
      : ctx.reply(MAP_SOON, { ...html, reply_markup: kb(ctx) });
  bot.hears(BUTTONS.map, openMap);
  // Keyboards sent while the map button was a web_app button: the Mini App, opened without
  // initData, sends this back (Telegram.WebApp.sendData). Refresh the keyboard, then offer the map.
  bot.on('message:web_app_data', async (ctx) => {
    await ctx.reply(KEYBOARD_UPDATED, { reply_markup: kb(ctx) });
    await openMap(ctx);
  });
  bot.hears(BUTTONS.stats, async (ctx, next) => {
    if (!isAdmin(ctx)) return next();
    await ctx.reply(formatStats(await loadStats(db)), { ...html, reply_markup: kb(ctx) });
  });
  bot.hears(BUTTONS.filters, async (ctx) => {
    const filters = await loadFilters(db, await hashOf(ctx));
    await ctx.reply(FILTERS_INTRO, { ...html, reply_markup: filtersKeyboard(filters) });
  });

  // The location is used for this search only and never stored.
  bot.on('message:location', (ctx) => showStation(ctx, ctx.msg.location.latitude, ctx.msg.location.longitude, 0, false));

  // Page = position of the search (rounded) and index in the list: arrows, "Annulla" and reports come back to it.
  const PAGE = '(-?\\d+\\.\\d+):(-?\\d+\\.\\d+):(\\d+)';
  bot.callbackQuery(new RegExp(`^p:${PAGE}$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const [, lat, lon, index] = ctx.match;
    await showStation(ctx, Number(lat), Number(lon), Number(index), true);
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

  bot.callbackQuery(new RegExp(`^rep:(\\d+):${PAGE}$`), async (ctx) => {
    const [, id, lat, lon, index] = ctx.match;
    if (!(await getStation(db, Number(id)))) {
      await ctx.answerCallbackQuery({ text: STATION_GONE });
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.editMessageText({ html: formatReportMenu(Number(id), `${lat}:${lon}:${index}`), skip_entity_detection: true });
  });

  bot.callbackQuery(new RegExp(`^r:(\\d+):([wpbno]):${PAGE}$`), async (ctx) => {
    const [, id, code, lat, lon, index] = ctx.match;
    if (!(await getStation(db, Number(id)))) {
      await ctx.answerCallbackQuery({ text: STATION_GONE });
      return;
    }
    const result = await addReport(db, Number(id), await hashOf(ctx), REPORT_CODES[code]);
    if (result !== 'ok') {
      await ctx.answerCallbackQuery({ text: result === 'too_soon' ? REPORT_TOO_SOON : REPORT_DAILY_LIMIT, show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery({ text: REPORT_THANKS });
    // Back to the card, with the new status.
    await showStation(ctx, Number(lat), Number(lon), Number(index), true);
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

  // --- Coffee in Telegram Stars ---

  bot.callbackQuery(/^tip:(\d+)$/, async (ctx) => {
    const stars = Number(ctx.match[1]);
    await ctx.answerCallbackQuery();
    if (!isTipAmount(stars)) return;
    await ctx.replyWithInvoice(TIP.title, TIP.description, TIP_PAYLOAD, 'XTR', [{ label: TIP.title, amount: stars }]);
  });

  // Telegram asks before charging; the answer must come within 10 seconds.
  bot.on('pre_checkout_query', (ctx) => {
    const q = ctx.preCheckoutQuery;
    const ok = q.currency === 'XTR' && q.invoice_payload === TIP_PAYLOAD && isTipAmount(q.total_amount);
    return ctx.answerPreCheckoutQuery(ok, ok ? undefined : { error_message: TIP.refused });
  });

  bot.on('message:successful_payment', async (ctx) => {
    const paid = ctx.msg.successful_payment;
    if (paid.currency !== 'XTR' || paid.invoice_payload !== TIP_PAYLOAD) return;
    const hash = await hashOf(ctx);
    await recordTip(db, hash, paid.telegram_payment_charge_id, paid.total_amount);
    await ctx.reply(TIP.thanks, { reply_markup: kb(ctx) });
    // Asked once, after the first coffee; hidden until they answer.
    if (!(await claimListingQuestion(db, hash))) return;
    const choices = new InlineKeyboard();
    if (ctx.from.username) choices.text(TIP.listingUsername(ctx.from.username), 'pub:u').row();
    choices.text(TIP.listingName(ctx.from.first_name), 'pub:n').row().text(TIP.listingNo, 'pub:no');
    await ctx.reply(TIP.listingAsk, { reply_markup: choices });
  });

  // The buttons stay, so the choice can be changed later.
  bot.callbackQuery(/^pub:(u|n|no)$/, async (ctx) => {
    const choice = ctx.match[1];
    const { username, first_name } = ctx.from;
    const listing = choice === 'no' ? 'no' : choice === 'u' && username ? 'username' : 'name';
    await setListing(db, await hashOf(ctx), listing, listing === 'username' ? `@${username}` : first_name);
    await ctx.answerCallbackQuery({ text: TIP.listingSaved(listing !== 'no') });
  });

  // Required for bots that accept Stars (Bot Platform Developer Terms 6.2.1). Not in the menu.
  bot.command('paysupport', async (ctx) => {
    const tips = await refundableTips(db, await hashOf(ctx));
    const day = (iso: string) => new Date(iso).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Rome' });
    const buttons = new InlineKeyboard();
    for (const t of tips) buttons.text(TIP.refundButton(t.amount, day(t.createdAt)), `rf:${t.id}`).row();
    await ctx.reply(TIP.paySupport(tips.length), { ...html, reply_markup: tips.length ? buttons : kb(ctx) });
  });

  // The Telegram id needed for the refund comes from this request: it is never stored.
  bot.callbackQuery(/^rf:(\d+)$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const tip = await refundableTip(db, await hashOf(ctx), id);
    try {
      if (!tip) throw new Error('no refundable tip');
      await ctx.api.refundStarPayment(ctx.from.id, tip.chargeId);
    } catch (e) {
      console.error('refund error', e instanceof Error ? e.message : String(e));
      await ctx.answerCallbackQuery({ text: TIP.refundFailed, show_alert: true });
      return;
    }
    await markRefunded(db, id);
    await ctx.answerCallbackQuery();
    await ctx.reply(TIP.refunded(tip.amount));
  });

  bot.on('callback_query', (ctx) => ctx.answerCallbackQuery());
  bot.on('message', (ctx) => ctx.reply(USE_BUTTONS, { reply_markup: kb(ctx) }));

  bot.catch((err) => {
    // No user data in logs: only the error.
    console.error('bot error', err.error instanceof Error ? err.error.message : String(err.error));
  });
  return bot;
}
