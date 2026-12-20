// Production only, run once after deploying the bot Worker (it changes the bot's settings on Telegram):
//   node bot/scripts/setup.ts https://<worker host>/webhook [mini app URL]
// Reads BOT_TOKEN and WEBHOOK_SECRET from .dev.vars: they must match the Worker's secrets.
// Once the webhook is set, `npm run bot:poll` stops working until the webhook is removed.
process.loadEnvFile('.dev.vars');
const { BOT_TOKEN, WEBHOOK_SECRET } = process.env;
const [webhookUrl, miniAppUrl] = process.argv.slice(2);
if (!BOT_TOKEN || !WEBHOOK_SECRET || !webhookUrl?.startsWith('https://')) {
  console.error('Usage: node bot/scripts/setup.ts https://<worker host>/webhook [mini app URL]');
  process.exit(2);
}

async function call(method: string, body: unknown) {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as { ok: boolean; description?: string };
  console.log(`${method}: ${data.ok ? 'ok' : data.description}`);
  if (!data.ok) process.exit(1);
}

await call('setWebhook', { url: webhookUrl, secret_token: WEBHOOK_SECRET, allowed_updates: ['message', 'callback_query', 'pre_checkout_query'] });
// Buttons only: no commands in the menu (/start keeps working).
await call('setMyCommands', { commands: [] });
await call('setChatMenuButton', {
  menu_button: miniAppUrl ? { type: 'web_app', text: 'Mappa', web_app: { url: miniAppUrl } } : { type: 'default' },
});

export {};
