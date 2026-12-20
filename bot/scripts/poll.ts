// Development only: receives updates with long polling and forwards them to the local Worker
// (`npm run bot:dev`), so the real webhook code runs without a tunnel.
// Never touches the bot's Telegram settings: if a webhook is set, getUpdates fails and this stops.
// Usage: node bot/scripts/poll.ts   (from the repository root)
process.loadEnvFile('.dev.vars');
const { BOT_TOKEN, WEBHOOK_SECRET } = process.env;
if (!BOT_TOKEN || !WEBHOOK_SECRET) throw new Error('BOT_TOKEN and WEBHOOK_SECRET must be in .dev.vars');
const WORKER = process.env.WORKER_URL ?? 'http://localhost:8787/webhook';

let offset = 0;
console.log(`Polling Telegram, forwarding to ${WORKER} (Ctrl+C to stop)`);
for (;;) {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getUpdates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ offset, timeout: 30, allowed_updates: ['message', 'callback_query', 'pre_checkout_query'] }),
  });
  const data = (await res.json()) as { ok: boolean; description?: string; result: Array<{ update_id: number }> };
  if (!data.ok) {
    console.error(`getUpdates: ${data.description}`);
    process.exit(1);
  }
  for (const update of data.result) {
    offset = update.update_id + 1;
    const fwd = await fetch(WORKER, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET },
      body: JSON.stringify(update),
    });
    console.log(`update ${update.update_id} -> ${fwd.status}`);
  }
}

export {};
