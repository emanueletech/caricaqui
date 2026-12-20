// Sets the bot's profile on Telegram: photo, description and short description.
// It changes the bot's settings: run only when one of them changes.
//   node bot/scripts/profile.ts [brand/mascot.png]   (the photo is sent only when given)
import { readFileSync } from 'node:fs';

// Shown in the empty chat, before /start (max 512 characters).
const DESCRIPTION = `⚡ Carica Qui ti aiuta a trovare le colonnine di ricarica per auto elettriche in Italia, con lo stato segnalato da chi le usa.

📍 Le colonnine più vicine appena apri l'app
🗺️ La mappa di tutta Italia, colorata per stato
🧭 Navigazione con Apple Maps, Google Maps o Waze
⚠️ Segnala se una colonnina funziona, è guasta o è occupata
⚙️ Filtri per potenza, presa e solo funzionanti

Tocca Avvia, poi Apri.

Creato da Emanuele Tech`;
// Shown in the bot's profile and when the bot is shared (max 120 characters).
const SHORT_DESCRIPTION = 'Colonnine di ricarica vicine in Italia, con lo stato segnalato dalla community. Creato da Emanuele Tech';

process.loadEnvFile('.dev.vars');
const api = (method: string) => `https://api.telegram.org/bot${process.env.BOT_TOKEN}/${method}`;

async function call(method: string, body: FormData | Record<string, unknown>) {
  const res = await fetch(api(method), body instanceof FormData
    ? { method: 'POST', body }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = (await res.json()) as { ok: boolean; description?: string };
  console.log(`${method}: ${data.ok ? 'ok' : data.description}`);
  if (!data.ok) process.exit(1);
}

if (process.argv[2]) {
  const form = new FormData();
  form.append('photo', JSON.stringify({ type: 'static', photo: 'attach://photo_file' }));
  form.append('photo_file', new Blob([readFileSync(process.argv[2])], { type: 'image/png' }), 'photo.png');
  await call('setMyProfilePhoto', form);
}
await call('setMyDescription', { description: DESCRIPTION });
await call('setMyShortDescription', { short_description: SHORT_DESCRIPTION });
