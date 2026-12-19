import type { Connector } from './types';

export const USER_AGENT = 'CaricaQui-sync/0.1 (+https://github.com/emanueletech/caricaqui)';

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);

/**
 * fetch with a timeout and retries on network errors and 429/5xx.
 * `waits` are the pauses before each retry, so attempts = waits.length + 1.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  { timeoutMs, waits }: { timeoutMs: number; waits: number[] },
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= waits.length; attempt++) {
    if (attempt > 0) await sleep(waits[attempt - 1]);
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return res;
      const body = (await res.text()).slice(0, 200);
      lastError = new HttpError(res.status, `HTTP ${res.status} from ${new URL(url).host}: ${body}`);
      if (!RETRYABLE.has(res.status)) break;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/** Parses power values such as "22 kW", "22kW", "7,4 kW", "11000 W", "50", "3.7 kW;22 kW" (max wins). */
export function parsePowerKw(value: string | undefined | null): number | null {
  if (!value) return null;
  let best: number | null = null;
  for (const part of value.split(/[;/]/)) {
    const m = part.trim().toLowerCase().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(kw|kva|w)?\b/);
    if (!m) continue;
    let kw = Number(m[1]);
    if (m[2] === 'w' || (!m[2] && kw >= 1000)) kw /= 1000;
    if (kw > 0 && kw <= 1000 && (best === null || kw > best)) best = kw;
  }
  return best;
}

/** Sums quantities of identical connectors (same type and power) and sorts them. */
export function normalizeConnectors(list: Connector[]): Connector[] {
  const byKey = new Map<string, Connector>();
  for (const c of list) {
    const key = `${c.type}|${c.powerKw ?? ''}`;
    const prev = byKey.get(key);
    if (prev) prev.quantity += c.quantity;
    else byKey.set(key, { ...c });
  }
  return [...byKey.values()].sort(
    (a, b) => a.type.localeCompare(b.type) || (b.powerKw ?? 0) - (a.powerKw ?? 0),
  );
}

export function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const s = value.replace(/\s+/g, ' ').trim();
  return s === '' ? null : s;
}

/** Fast non-cryptographic 53-bit string hash (cyrb53), used only for change detection. */
export function hashString(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export async function gzipJson(value: unknown): Promise<Uint8Array> {
  const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function gunzipJson<T>(data: ArrayBuffer | Uint8Array | number[]): Promise<T> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text()) as T;
}
