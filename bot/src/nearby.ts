// "Colonnine vicine": bounding box on the lat/lon index, then distance and filters in the Worker.
import type { Db } from '../../shared/db.ts';
import { boundingBox, haversineM } from '../../shared/geo.ts';
import {
  type Connector, type Filters, LAST_REPORT_SQL, type LastReport, matchesFilters, parseLastReport, statusCutoffs,
} from '../../shared/stations.ts';

/** The bot shows one station at a time, with arrows. */
export const PAGE_SIZE = 1;
/** Radii tried in turn until a page (plus one, to know if there are more) is found. */
export const RADII_KM = [5, 20, 60, 150];
/** Rows per query, nearest first (sorted by D1, so the Worker stays within its CPU limit). */
const CANDIDATES = 300;

export interface NearbyStation {
  id: number;
  name: string | null;
  address: string | null;
  city: string | null;
  lat: number;
  lon: number;
  operator: string | null;
  maxPowerKw: number | null;
  connectors: Connector[];
  last: LastReport | null;
  distanceM: number;
}

interface Row {
  id: number;
  name: string | null;
  address: string | null;
  city: string | null;
  lat: number;
  lon: number;
  operator: string | null;
  max_power_kw: number | null;
  connectors: string;
  last_report: string | null;
}

const SELECT = `SELECT s.id, s.name, s.address, s.city, s.lat, s.lon, s.operator, s.max_power_kw, s.connectors,
  ${LAST_REPORT_SQL} AS last_report FROM stations s`;

function toStation(r: Row, distanceM: number): NearbyStation {
  let connectors: Connector[] = [];
  try {
    connectors = JSON.parse(r.connectors) as Connector[];
  } catch {
    // keep empty
  }
  return {
    id: r.id, name: r.name, address: r.address, city: r.city, lat: r.lat, lon: r.lon, operator: r.operator,
    maxPowerKw: r.max_power_kw, connectors, last: parseLastReport(r.last_report), distanceM,
  };
}

export async function findNearby(
  db: Db,
  lat: number,
  lon: number,
  filters: Filters,
  offset: number,
  now = Date.now(),
): Promise<{ stations: NearbyStation[]; hasMore: boolean; radiusKm: number }> {
  const cutoffs = statusCutoffs(now);
  const k = Math.cos((lat * Math.PI) / 180) ** 2;
  let found: NearbyStation[] = [];
  let radiusKm = RADII_KM[0];
  for (radiusKm of RADII_KM) {
    const b = boundingBox(lat, lon, radiusKm);
    const rows = await db.all<Row>(
      db
        .prepare(
          `${SELECT} WHERE s.removed_at IS NULL AND s.lat BETWEEN ? AND ? AND s.lon BETWEEN ? AND ?
           ORDER BY (s.lat - ?) * (s.lat - ?) + (s.lon - ?) * (s.lon - ?) * ? LIMIT ?`,
        )
        .bind(...cutoffs, b.minLat, b.maxLat, b.minLon, b.maxLon, lat, lat, lon, lon, k, CANDIDATES),
    );
    found = rows
      .map((r) => toStation(r, haversineM(lat, lon, r.lat, r.lon)))
      .filter((s) => s.distanceM <= radiusKm * 1000 && matchesFilters(s.connectors, s.last, filters))
      .sort((a, b) => a.distanceM - b.distanceM);
    if (found.length > offset + PAGE_SIZE) break;
  }
  return { stations: found.slice(offset, offset + PAGE_SIZE), hasMore: found.length > offset + PAGE_SIZE, radiusKm };
}

export async function getStation(db: Db, id: number, now = Date.now()): Promise<NearbyStation | null> {
  const [row] = await db.all<Row>(db.prepare(`${SELECT} WHERE s.id = ? AND s.removed_at IS NULL`).bind(...statusCutoffs(now), id));
  return row ? toStation(row, 0) : null;
}
