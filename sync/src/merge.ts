// Deduplication between Open Charge Map and OpenStreetMap (SPEC §4):
// same station if closer than 30 m and same operator (or operator missing on one side).
import type { Connector, MergedStation, SourceStation } from './types.ts';
import { normalizeConnectors } from './util.ts';

export const DUPLICATE_DISTANCE_M = 30;
const CELL_DEG = 0.001; // ~111 m of latitude, larger than the match distance

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const LEGAL_SUFFIXES = new Set(['spa', 'srl', 'srls', 'scarl', 'sa', 'ag', 'gmbh', 'inc', 'ltd', 'bv', 'nv', 'co']);

/** "Tesla, Inc." -> "tesla", "Enel X Way S.r.l." -> "enelxway", "Tesla (destination)" -> "tesla". */
export function operatorKey(name: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\b([a-z])\.(?=[a-z]\.)/g, '$1') // s.p.a. -> spa.
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w && !LEGAL_SUFFIXES.has(w));
  return words.join('');
}

export function operatorsCompatible(a: string[], b: string[]): boolean {
  const ka = a.map(operatorKey).filter((k) => k.length >= 2);
  const kb = b.map(operatorKey).filter((k) => k.length >= 2);
  if (ka.length === 0 || kb.length === 0) return true;
  return ka.some((x) => kb.some((y) => x === y || (Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x)))));
}

function completeness(s: SourceStation): number {
  let score = 0;
  for (const v of [s.name, s.address, s.city, s.province, s.operator]) if (v) score++;
  score += Math.min(s.connectors.length, 3);
  score += s.connectors.filter((c) => c.powerKw !== null).length > 0 ? 2 : 0;
  return score;
}

function maxPower(connectors: Connector[]): number | null {
  let max: number | null = null;
  for (const c of connectors) if (c.powerKw !== null && (max === null || c.powerKw > max)) max = c.powerKw;
  return max;
}

function toMerged(base: SourceStation, other: SourceStation | null): MergedStation {
  const pick = <K extends 'name' | 'address' | 'city' | 'province' | 'operator'>(k: K) => base[k] ?? other?.[k] ?? null;
  const connectors = base.connectors.length > 0 ? base.connectors : (other?.connectors ?? []);
  const ocm = base.source === 'ocm' ? base : other?.source === 'ocm' ? other : null;
  const osm = base.source === 'osm' ? base : other?.source === 'osm' ? other : null;
  return {
    name: pick('name'),
    address: pick('address'),
    city: pick('city'),
    province: pick('province'),
    lat: base.lat,
    lon: base.lon,
    operator: pick('operator'),
    maxPowerKw: maxPower(connectors),
    access: base.access === 'membership' || other?.access === 'membership' ? 'membership' : 'public',
    ocmId: ocm ? Number(ocm.sourceId) : null,
    osmId: osm ? osm.sourceId : null,
    connectors,
  };
}

/** Keeps the first occurrence of each source id (OSM ways crossing a region border show up twice). */
function uniqueById(list: SourceStation[]): SourceStation[] {
  const seen = new Set<string>();
  return list.filter((s) => (seen.has(s.sourceId) ? false : (seen.add(s.sourceId), true)));
}

const cellOf = (lat: number, lon: number) => `${Math.floor(lat / CELL_DEG)}:${Math.floor(lon / CELL_DEG)}`;

function buildGrid(list: SourceStation[]): Map<string, number[]> {
  const grid = new Map<string, number[]>();
  list.forEach((s, i) => {
    const k = cellOf(s.lat, s.lon);
    const cell = grid.get(k);
    if (cell) cell.push(i);
    else grid.set(k, [i]);
  });
  return grid;
}

function* neighbours(grid: Map<string, number[]>, lat: number, lon: number): Generator<number> {
  const cy = Math.floor(lat / CELL_DEG);
  const cx = Math.floor(lon / CELL_DEG);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) yield* grid.get(`${cy + dy}:${cx + dx}`) ?? [];
}

const osmIdOrder = (a: SourceStation, b: SourceStation) =>
  a.sourceId.localeCompare(b.sourceId, 'en', { numeric: true });

/**
 * OSM sometimes maps every charger of a site as its own node: the same rule
 * (< 30 m, compatible operator) folds them into one station, summing the connectors.
 * Members join the group of a seed (lowest id first), so groups cannot chain along a road.
 */
export function collapseSameSite(input: SourceStation[]): SourceStation[] {
  const list = [...input].sort(osmIdOrder);
  const grid = buildGrid(list);
  const taken = new Set<number>();
  const out: SourceStation[] = [];
  list.forEach((seed, i) => {
    if (taken.has(i)) return;
    taken.add(i);
    const members = [seed];
    for (const j of neighbours(grid, seed.lat, seed.lon)) {
      if (taken.has(j)) continue;
      const s = list[j];
      if (haversineM(seed.lat, seed.lon, s.lat, s.lon) < DUPLICATE_DISTANCE_M && operatorsCompatible(seed.operatorKeys, s.operatorKeys)) {
        taken.add(j);
        members.push(s);
      }
    }
    if (members.length === 1) {
      out.push(seed);
      return;
    }
    const first = <K extends 'name' | 'address' | 'city' | 'province' | 'operator'>(k: K) => members.find((m) => m[k])?.[k] ?? null;
    out.push({
      ...seed,
      name: first('name'),
      address: first('address'),
      city: first('city'),
      province: first('province'),
      operator: first('operator'),
      operatorKeys: [...new Set(members.flatMap((m) => m.operatorKeys))],
      connectors: normalizeConnectors(members.flatMap((m) => m.connectors)),
    });
  });
  return out;
}

/**
 * Pairs each OCM station with at most one OSM station (nearest first) and
 * returns one record per pair or unpaired station.
 */
export function mergeSources(
  ocmIn: SourceStation[],
  osmIn: SourceStation[],
): { stations: MergedStation[]; matched: number; osmCollapsed: number } {
  const ocm = uniqueById(ocmIn);
  const osm = collapseSameSite(uniqueById(osmIn));
  const grid = buildGrid(ocm);

  const pairs: Array<{ o: number; m: number; d: number }> = [];
  osm.forEach((s, m) => {
    for (const o of neighbours(grid, s.lat, s.lon)) {
      const d = haversineM(s.lat, s.lon, ocm[o].lat, ocm[o].lon);
      if (d < DUPLICATE_DISTANCE_M && operatorsCompatible(ocm[o].operatorKeys, s.operatorKeys)) pairs.push({ o, m, d });
    }
  });
  pairs.sort((a, b) => a.d - b.d);

  const ocmPair = new Map<number, number>();
  const osmPaired = new Set<number>();
  for (const p of pairs) {
    if (ocmPair.has(p.o) || osmPaired.has(p.m)) continue;
    ocmPair.set(p.o, p.m);
    osmPaired.add(p.m);
  }

  const stations: MergedStation[] = [];
  ocm.forEach((s, o) => {
    const m = ocmPair.get(o);
    if (m === undefined) {
      stations.push(toMerged(s, null));
      return;
    }
    const other = osm[m];
    // Keep the more complete record; on a tie OCM wins (primary source).
    stations.push(completeness(other) > completeness(s) ? toMerged(other, s) : toMerged(s, other));
  });
  osm.forEach((s, m) => {
    if (!osmPaired.has(m)) stations.push(toMerged(s, null));
  });
  return { stations, matched: ocmPair.size, osmCollapsed: osmIn.length - osm.length };
}
