// Telegram webhook, Mini App API and Mini App files (static assets, served before the Worker runs).
import { Api, webhookCallback } from 'grammy';
import { handleApi } from './api.ts';
import { createBot } from './bot.ts';
import { formatStats, TIP } from './texts.ts';
import { publicSupporters, TIP_NAMES, TIP_PAYLOAD } from './supporters.ts';
import { loadStats } from './users.ts';
import { bindingDb } from './d1-binding.ts';
import type { Db } from '../../shared/db.ts';

export interface Env {
  DB: D1Database;
  BOT_TOKEN: string;
  USER_HASH_SALT: string;
  WEBHOOK_SECRET: string;
  MINIAPP_URL?: string;
  /** Telegram id of the owner: statistics button and daily summary. */
  ADMIN_ID?: string;
}

const adminId = (env: Env) => (env.ADMIN_ID ? Number(env.ADMIN_ID) : undefined);

let handler: ((req: Request) => Promise<Response>) | undefined;
let apiDb: Db | undefined;

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      apiDb ??= bindingDb(env.DB);
      const tipInvoiceLink = (stars: number) =>
        new Api(env.BOT_TOKEN).createInvoiceLink(TIP_NAMES[stars], TIP.description, TIP_PAYLOAD, '', 'XTR', [{ label: TIP_NAMES[stars], amount: stars }]);
      return handleApi(req, { db: apiDb, botToken: env.BOT_TOKEN, userHashSalt: env.USER_HASH_SALT, adminId: adminId(env), tipInvoiceLink });
    }
    // Public list for the shared supporters page (emanueletech.com/sostenitori): names only, no amounts.
    if (req.method === 'GET' && url.pathname === '/supporters.json') {
      apiDb ??= bindingDb(env.DB);
      return new Response(JSON.stringify(await publicSupporters(apiDb)), {
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=600', 'Access-Control-Allow-Origin': '*' },
      });
    }
    if (req.method !== 'POST' || url.pathname !== '/webhook') return new Response('Not found', { status: 404 });
    // One bot per isolate: getMe is called once, not on every update.
    handler ??= webhookCallback(
      createBot({ token: env.BOT_TOKEN, db: bindingDb(env.DB), userHashSalt: env.USER_HASH_SALT, miniAppUrl: env.MINIAPP_URL || undefined, adminId: adminId(env) }),
      'cloudflare-mod',
      { secretToken: env.WEBHOOK_SECRET },
    );
    return handler(req);
  },

  // Morning summary for the owner (cron in wrangler.jsonc).
  async scheduled(_event, env): Promise<void> {
    const id = adminId(env);
    if (!id) return;
    const stats = await loadStats(bindingDb(env.DB));
    await new Api(env.BOT_TOKEN).sendMessage(id, formatStats(stats, '☀️ <b>Carica Qui, il riepilogo</b>'), { parse_mode: 'HTML' });
  },
} satisfies ExportedHandler<Env>;
