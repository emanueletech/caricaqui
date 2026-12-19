// Open Charge Map: https://openchargemap.org/site/develop/api
import type { Connector, ConnectorType, SourceStation } from './types.ts';
import { cleanText, fetchWithRetry, normalizeConnectors, USER_AGENT } from './util.ts';

const API = 'https://api.openchargemap.io/v3';
const PAGE_SIZE = 5000;
const MAX_PAGES = 100; // safety stop: Italy is well below 500k POIs

// OCM reference ids (https://api.openchargemap.io/v3/referencedata).
const USAGE_MEMBERSHIP = 4; // Public - Membership Required
const USAGE_PRIVATE = new Set([2, 3, 6]); // Private - Restricted, Privately Owned, Private - Staff/Visitors
const STATUS_EXCLUDED = new Set([150, 200, 210]); // Planned, Removed (decommissioned), Removed (duplicate)

/** Fallback when a connection type is missing from the reference data. */
const CONNECTION_TYPE_FALLBACK: Record<number, ConnectorType> = {
  25: 'type2', // Type 2 (Socket Only)
  1036: 'type2', // Type 2 (Tethered Connector)
  33: 'ccs', // CCS (Type 2)
  32: 'ccs', // CCS (Type 1)
  2: 'chademo',
};

export interface OcmReference {
  operators: Map<number, string | null>;
  connectionTypes: Map<number, ConnectorType>;
}

interface OcmPoi {
  ID: number;
  OperatorID?: number | null;
  UsageTypeID?: number | null;
  StatusTypeID?: number | null;
  AddressInfo?: {
    Title?: string | null;
    AddressLine1?: string | null;
    AddressLine2?: string | null;
    Town?: string | null;
    StateOrProvince?: string | null;
    Latitude?: number | null;
    Longitude?: number | null;
  } | null;
  Connections?: Array<{
    ConnectionTypeID?: number | null;
    PowerKW?: number | null;
    Quantity?: number | null;
  }> | null;
}

/** OCM operator titles carry country suffixes such as "Acea (IT)". */
export function cleanOperator(title: string | null): string | null {
  const t = title?.replace(/\s*\((IT|Italy|Italia|EU|Europe)\)\s*$/i, '').trim();
  return t ? t : null;
}

/** OCM towns are sometimes in English. */
const CITY_NAMES: Record<string, string> = {
  rome: 'Roma', milan: 'Milano', naples: 'Napoli', turin: 'Torino', florence: 'Firenze', venice: 'Venezia',
  genoa: 'Genova', padua: 'Padova', syracuse: 'Siracusa', leghorn: 'Livorno', mantua: 'Mantova',
};

export function cleanCity(town: string | null): string | null {
  return town ? (CITY_NAMES[town.toLowerCase()] ?? town) : null;
}

export function classifyConnectionTitle(title: string): ConnectorType {
  const t = title.toLowerCase();
  if (t.includes('ccs') || t.includes('combo')) return 'ccs';
  if (t.includes('chademo')) return 'chademo';
  if (t.includes('type 2') || t.includes('mennekes')) return 'type2';
  return 'other';
}

export function parseReference(data: {
  Operators?: Array<{ ID: number; Title?: string | null }>;
  ConnectionTypes?: Array<{ ID: number; Title?: string | null }>;
}): OcmReference {
  const operators = new Map<number, string | null>();
  for (const op of data.Operators ?? []) {
    const title = cleanText(op.Title);
    // Placeholders such as "(Unknown Operator)" or "(Business Owner at Location)".
    operators.set(op.ID, title && !title.startsWith('(') ? cleanOperator(title) : null);
  }
  const connectionTypes = new Map<number, ConnectorType>();
  for (const ct of data.ConnectionTypes ?? []) {
    connectionTypes.set(ct.ID, CONNECTION_TYPE_FALLBACK[ct.ID] ?? classifyConnectionTitle(ct.Title ?? ''));
  }
  return { operators, connectionTypes };
}

/** Returns null for POIs that are not useful (private, planned, removed, without coordinates). */
export function normalizeOcmPoi(poi: OcmPoi, ref: OcmReference): SourceStation | null {
  const a = poi.AddressInfo;
  const lat = a?.Latitude;
  const lon = a?.Longitude;
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (poi.UsageTypeID != null && USAGE_PRIVATE.has(poi.UsageTypeID)) return null;
  if (poi.StatusTypeID != null && STATUS_EXCLUDED.has(poi.StatusTypeID)) return null;

  const connectors: Connector[] = [];
  for (const c of poi.Connections ?? []) {
    const id = c.ConnectionTypeID ?? 0;
    connectors.push({
      type: ref.connectionTypes.get(id) ?? CONNECTION_TYPE_FALLBACK[id] ?? 'other',
      powerKw: typeof c.PowerKW === 'number' && c.PowerKW > 0 ? c.PowerKW : null,
      quantity: typeof c.Quantity === 'number' && c.Quantity > 0 ? c.Quantity : 1,
    });
  }

  const operator = poi.OperatorID != null ? (ref.operators.get(poi.OperatorID) ?? null) : null;
  const line1 = cleanText(a?.AddressLine1);
  const line2 = cleanText(a?.AddressLine2);
  return {
    source: 'ocm',
    sourceId: String(poi.ID),
    name: cleanText(a?.Title),
    address: line1 && line2 ? `${line1}, ${line2}` : (line1 ?? line2),
    city: cleanCity(cleanText(a?.Town)),
    province: cleanText(a?.StateOrProvince),
    lat,
    lon,
    operator,
    operatorKeys: operator ? [operator] : [],
    access: poi.UsageTypeID === USAGE_MEMBERSHIP ? 'membership' : 'public',
    connectors: normalizeConnectors(connectors),
  };
}

async function ocmGet(path: string, apiKey: string): Promise<unknown> {
  const res = await fetchWithRetry(
    `${API}${path}`,
    { headers: { 'X-API-Key': apiKey, 'User-Agent': USER_AGENT, Accept: 'application/json' } },
    { timeoutMs: 120_000, waits: [10_000, 30_000] },
  );
  return res.json();
}

/** Downloads every Italian POI, paging by id. Throws if anything fails. */
export async function fetchOcm(apiKey: string): Promise<SourceStation[]> {
  const ref = parseReference((await ocmGet('/referencedata', apiKey)) as Parameters<typeof parseReference>[0]);
  if (ref.connectionTypes.size === 0) throw new Error('OCM reference data is empty');

  const stations: SourceStation[] = [];
  let lastId = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({
      countrycode: 'IT',
      compact: 'true',
      verbose: 'false',
      sortby: 'id_asc',
      greaterthanid: String(lastId),
      maxresults: String(PAGE_SIZE),
      client: 'caricaqui',
    });
    const pois = (await ocmGet(`/poi?${params}`, apiKey)) as OcmPoi[];
    if (!Array.isArray(pois)) throw new Error('OCM returned an unexpected payload');
    if (pois.length === 0) return stations;
    const maxId = Math.max(...pois.map((p) => p.ID));
    if (!(maxId > lastId)) throw new Error(`OCM paging did not advance past id ${lastId}`);
    lastId = maxId;
    for (const poi of pois) {
      const s = normalizeOcmPoi(poi, ref);
      if (s) stations.push(s);
    }
  }
  throw new Error(`OCM paging exceeded ${MAX_PAGES} pages`);
}
