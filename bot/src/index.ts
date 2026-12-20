// Telegram webhook, Mini App API and Mini App files (static assets, served before the Worker runs).
import { webhookCallback } from 'grammy';
import { handleApi } from './api.ts';
import { createBot } from './bot.ts';
import { bindingDb } from './d1-binding.ts';

export interface Env {
  DB: D1Database;
  BOT_TOKEN: string;
  USER_HASH_SALT: string;
  WEBHOOK_SECRET: string;
  MINIAPP_URL?: string;
}

let handler: ((req: Request) => Promise<Response>) | undefined;

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApi(req, { db: bindingDb(env.DB), botToken: env.BOT_TOKEN, userHashSalt: env.USER_HASH_SALT });
    }
    if (req.method !== 'POST' || url.pathname !== '/webhook') return new Response('Not found', { status: 404 });
    // One bot per isolate: getMe is called once, not on every update.
    handler ??= webhookCallback(
      createBot({ token: env.BOT_TOKEN, db: bindingDb(env.DB), userHashSalt: env.USER_HASH_SALT, miniAppUrl: env.MINIAPP_URL || undefined }),
      'cloudflare-mod',
      { secretToken: env.WEBHOOK_SECRET },
    );
    return handler(req);
  },
} satisfies ExportedHandler<Env>;
