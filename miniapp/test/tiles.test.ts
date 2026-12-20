// PartsSource must return exactly the bytes of the original archive, across part boundaries.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PartsSource } from '../src/tiles.ts';

const PART = 8;
const archive = Uint8Array.from({ length: 30 }, (_, i) => i);

function serve() {
  const fetched: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url);
    if (url.endsWith('/latest.json')) return Response.json({ build: 'b1', size: archive.length, partSize: PART, parts: 4 });
    const i = Number(url.match(/\/b1\/(\d+)\.bin$/)![1]);
    return new Response(archive.slice(i * PART, (i + 1) * PART));
  });
  return fetched;
}

afterEach(() => vi.unstubAllGlobals());

describe('PartsSource', () => {
  it('slices within one part and across several', async () => {
    const fetched = serve();
    const src = new PartsSource('https://t');
    const bytes = async (o: number, l: number) => [...new Uint8Array((await src.getBytes(o, l)).data)];
    expect(await bytes(2, 3)).toEqual([2, 3, 4]);
    expect(await bytes(6, 12)).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect(await bytes(25, 100)).toEqual([25, 26, 27, 28, 29]);
    expect((await src.getBytes(0, 1)).etag).toBe('b1');
    // Each part is fetched once.
    expect(fetched.filter((u) => u.endsWith('/b1/0.bin'))).toHaveLength(1);
  });

  it('evicts the least recently used parts', async () => {
    const fetched = serve();
    const src = new PartsSource('https://t', 2);
    await src.getBytes(0, 1); // part 0
    await src.getBytes(8, 1); // part 1
    await src.getBytes(0, 1); // part 0 again: now most recent
    await src.getBytes(16, 1); // part 2 evicts part 1
    await src.getBytes(0, 1);
    await src.getBytes(8, 1);
    expect(fetched.filter((u) => u.endsWith('.bin'))).toEqual(['https://t/b1/0.bin', 'https://t/b1/1.bin', 'https://t/b1/2.bin', 'https://t/b1/1.bin']);
  });
});
