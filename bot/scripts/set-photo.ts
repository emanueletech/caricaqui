// Sets the bot's profile photo on Telegram (changes the bot's settings: run only when the image changes).
//   node bot/scripts/set-photo.ts [brand/mascot-640.png]
import { readFileSync } from 'node:fs';

process.loadEnvFile('.dev.vars');
const file = process.argv[2] ?? 'brand/mascot-640.png';
const form = new FormData();
form.append('photo', JSON.stringify({ type: 'static', photo: 'attach://photo_file' }));
form.append('photo_file', new Blob([readFileSync(file)], { type: 'image/png' }), 'photo.png');
const res = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/setMyProfilePhoto`, { method: 'POST', body: form });
const data = (await res.json()) as { ok: boolean; description?: string };
console.log(`setMyProfilePhoto: ${data.ok ? 'ok' : data.description}`);
if (!data.ok) process.exit(1);
