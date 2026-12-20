// Telegram Mini App initData validation (HMAC-SHA256, see core.telegram.org/bots/webapps).
// Same implementation as Pari's worker/src/auth.ts.

export interface InitData {
  userId: number;
  startParam: string | null;
  authDate: number;
}

const enc = new TextEncoder();

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(data));
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** Signs initData the way Telegram does. Used by tests and local tools. */
export async function signInitData(params: Record<string, string>, botToken: string): Promise<string> {
  const dataCheck = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('\n');
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  const usp = new URLSearchParams(params);
  usp.set('hash', toHex(await hmac(secret, dataCheck)));
  return usp.toString();
}

/** The user id comes only from signed data, never from the client. */
export async function validateInitData(
  raw: string,
  botToken: string,
  maxAgeSeconds = 24 * 3600,
  now = Math.floor(Date.now() / 1000),
): Promise<InitData | null> {
  if (!raw || !botToken) return null;
  const params = new URLSearchParams(raw);
  const hash = params.get('hash');
  if (!hash) return null;
  const entries: string[] = [];
  for (const [k, v] of params) if (k !== 'hash') entries.push(`${k}=${v}`);
  entries.sort();
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  if (!safeEqual(toHex(await hmac(secret, entries.join('\n'))), hash)) return null;

  const authDate = Number(params.get('auth_date') ?? 0);
  if (!authDate || now - authDate > maxAgeSeconds) return null;
  try {
    const user = JSON.parse(params.get('user') ?? '') as { id?: unknown };
    if (typeof user.id !== 'number') return null;
    return { userId: user.id, startParam: params.get('start_param'), authDate };
  } catch {
    return null;
  }
}
