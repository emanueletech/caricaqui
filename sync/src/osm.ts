// OpenStreetMap via Overpass, one Italian region per query.
import type { Connector, ConnectorType, SourceStation } from './types.ts';
import { cleanCity } from './ocm.ts';
import { cleanText, fetchWithRetry, normalizeConnectors, parsePowerKw, USER_AGENT } from './util.ts';

/** Italian regions (ISO 3166-2, OSM admin_level=4). */
export const REGIONS: Record<string, string> = {
  'IT-21': 'Piemonte',
  'IT-23': "Valle d'Aosta",
  'IT-25': 'Lombardia',
  'IT-32': 'Trentino-Alto Adige',
  'IT-34': 'Veneto',
  'IT-36': 'Friuli-Venezia Giulia',
  'IT-42': 'Liguria',
  'IT-45': 'Emilia-Romagna',
  'IT-52': 'Toscana',
  'IT-55': 'Umbria',
  'IT-57': 'Marche',
  'IT-62': 'Lazio',
  'IT-65': 'Abruzzo',
  'IT-67': 'Molise',
  'IT-72': 'Campania',
  'IT-75': 'Puglia',
  'IT-77': 'Basilicata',
  'IT-78': 'Calabria',
  'IT-82': 'Sicilia',
  'IT-88': 'Sardegna',
};

export const DEFAULT_OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter', // VK Maps mirror, used when the main one is busy
];

const SOCKET_TYPES: Record<string, ConnectorType> = {
  type2: 'type2',
  type2_cable: 'type2',
  type2_combo: 'ccs',
  ccs: 'ccs',
  tesla_supercharger_ccs: 'ccs',
  chademo: 'chademo',
};
const CAR_SOCKETS = new Set(Object.keys(SOCKET_TYPES));
const DENIED_ACCESS = new Set(['private', 'no', 'permit']);
const YES = new Set(['yes', 'designated']);

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/** Returns null for private stations, stations meant only for bikes/scooters and mistagged routes. */
export function normalizeOsmElement(el: OsmElement): SourceStation | null {
  const tags = el.tags ?? {};
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  if (DENIED_ACCESS.has(tags.access)) return null;
  if (tags.motorcar === 'no') return null;
  // Some access-road route relations carry amenity=charging_station by mistake.
  if (tags.type === 'route' || tags.route) return null;

  const connectors: Connector[] = [];
  let hasCarSocket = false;
  for (const [key, value] of Object.entries(tags)) {
    const m = key.match(/^socket:([a-z0-9_]+)$/);
    if (!m) continue;
    const quantity = value === 'yes' ? 1 : Number.parseInt(value, 10);
    if (!(quantity > 0)) continue;
    if (CAR_SOCKETS.has(m[1])) hasCarSocket = true;
    connectors.push({
      type: SOCKET_TYPES[m[1]] ?? 'other',
      powerKw: parsePowerKw(tags[`socket:${m[1]}:output`]),
      quantity,
    });
  }

  const forSmallVehicles = YES.has(tags.bicycle) || YES.has(tags.scooter) || YES.has(tags.motorcycle);
  if (forSmallVehicles && !hasCarSocket && !YES.has(tags.motorcar)) return null;

  const street = cleanText(tags['addr:street']);
  const number = cleanText(tags['addr:housenumber']);
  const operator = cleanText(tags.operator) ?? cleanText(tags.brand) ?? cleanText(tags.network);
  return {
    source: 'osm',
    sourceId: `${el.type}/${el.id}`,
    name: cleanText(tags.name),
    address: street && number ? `${street} ${number}` : street,
    city: cleanCity(cleanText(tags['addr:city'])),
    province: cleanText(tags['addr:province']),
    lat,
    lon,
    operator,
    operatorKeys: [tags.operator, tags.brand, tags.network].map(cleanText).filter((v): v is string => !!v),
    access: 'public',
    connectors: normalizeConnectors(connectors),
  };
}

export function overpassQuery(region: string): string {
  return (
    `[out:json][timeout:180];` +
    `area["ISO3166-2"="${region}"]["admin_level"="4"]->.r;` +
    `nwr["amenity"="charging_station"](area.r);` +
    `out center tags;`
  );
}

/** Downloads one region, trying each endpoint in turn. Throws if all fail. */
export async function fetchOsmRegion(region: string, urls: string[]): Promise<SourceStation[]> {
  const errors: string[] = [];
  for (const url of urls) {
    try {
      const res = await fetchWithRetry(
        url,
        {
          method: 'POST',
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({ data: overpassQuery(region) }),
        },
        { timeoutMs: 200_000, waits: [20_000, 60_000] },
      );
      const data = (await res.json()) as { elements?: OsmElement[]; remark?: string };
      // Overpass reports timeouts and out-of-memory as a 200 with a remark.
      if (data.remark && /error/i.test(data.remark)) throw new Error(`Overpass remark: ${data.remark}`);
      const elements = data.elements ?? [];
      // Every Italian region has charging stations: an empty result means a failed area lookup.
      if (elements.length === 0) throw new Error('Overpass returned no elements');
      const out: SourceStation[] = [];
      for (const el of elements) {
        const s = normalizeOsmElement(el);
        if (s) out.push(s);
      }
      return out;
    } catch (err) {
      errors.push(`${new URL(url).host}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`OSM ${region} failed: ${errors.join(' | ')}`);
}
