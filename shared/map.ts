// Compact station list for the Mini App map, written by the nightly sync as one snapshot row and
// served as is: the Worker never parses it (free plan: 10 ms of CPU per request).
import type { Connector, ConnectorType } from './stations.ts';

/** [id, lat, lon, max power kW (0 = unknown), connectors] */
export type MapStation = [number, number, number, number, string];

const CODES: Record<ConnectorType, string> = { type2: 't', ccs: 'c', chademo: 'h', other: 'o' };
const TYPES: Record<string, ConnectorType> = { t: 'type2', c: 'ccs', h: 'chademo', o: 'other' };

/** "c150,t22,t": type letter followed by the power in kW, if known (quantities are not needed on the map). */
export function encodeConnectors(list: Connector[]): string {
  return list.map((c) => CODES[c.type] + (c.powerKw ? Math.round(c.powerKw) : '')).join(',');
}

export function decodeConnectors(s: string): Connector[] {
  if (!s) return [];
  return s.split(',').map((p) => ({ type: TYPES[p[0]] ?? 'other', powerKw: p.length > 1 ? Number(p.slice(1)) : null, quantity: 1 }));
}

/** ~1 m precision is plenty for a marker and keeps the snapshot small. */
export function toMapStation(id: number, lat: number, lon: number, maxPowerKw: number | null, connectors: Connector[]): MapStation {
  const r = (v: number) => Math.round(v * 1e5) / 1e5;
  return [id, r(lat), r(lon), maxPowerKw ? Math.round(maxPowerKw) : 0, encodeConnectors(connectors)];
}
