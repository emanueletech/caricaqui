// PMTiles source over the archive split into equal parts (tiles/split.ts). Static assets do not answer
// range requests, so whole parts are fetched (immutable, cached by the browser) and sliced here.
import type { RangeResponse, Source } from 'pmtiles';

interface Latest {
  build: string;
  size: number;
  partSize: number;
  parts: number;
}

export class PartsSource implements Source {
  private latest: Promise<Latest>;
  private cache = new Map<number, Promise<ArrayBuffer>>(); // insertion order = least recently used first

  constructor(
    private base: string,
    private maxParts = 64, // 16 MiB with 256 KiB parts
  ) {
    this.latest = fetch(`${base}/latest.json`).then((r) => {
      if (!r.ok) throw new Error(`latest.json: ${r.status}`);
      return r.json() as Promise<Latest>;
    });
  }

  getKey(): string {
    return this.base;
  }

  private part(l: Latest, i: number): Promise<ArrayBuffer> {
    let p = this.cache.get(i);
    if (p) this.cache.delete(i);
    else {
      p = fetch(`${this.base}/${l.build}/${i}.bin`).then((r) => {
        if (!r.ok) throw new Error(`part ${i}: ${r.status}`);
        return r.arrayBuffer();
      });
      p.catch(() => this.cache.delete(i));
    }
    this.cache.set(i, p);
    while (this.cache.size > this.maxParts) this.cache.delete(this.cache.keys().next().value!);
    return p;
  }

  // The abort signal is ignored on purpose: a part is shared by many tiles.
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const l = await this.latest;
    const end = Math.min(offset + length, l.size);
    const first = Math.floor(offset / l.partSize);
    const last = Math.floor((end - 1) / l.partSize);
    const ids = Array.from({ length: last - first + 1 }, (_, k) => first + k);
    const bufs = await Promise.all(ids.map((i) => this.part(l, i)));
    if (bufs.length === 1) return { data: bufs[0].slice(offset - first * l.partSize, end - first * l.partSize), etag: l.build };
    const out = new Uint8Array(end - offset);
    let pos = 0;
    bufs.forEach((buf, k) => {
      const i = first + k;
      const from = Math.max(offset, i * l.partSize) - i * l.partSize;
      const to = Math.min(end, (i + 1) * l.partSize) - i * l.partSize;
      out.set(new Uint8Array(buf, from, to - from), pos);
      pos += to - from;
    });
    return { data: out.buffer, etag: l.build };
  }
}
