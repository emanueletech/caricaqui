export type ConnectorType = 'type2' | 'ccs' | 'chademo' | 'other';
export type Access = 'public' | 'membership';

export interface Connector {
  type: ConnectorType;
  powerKw: number | null;
  quantity: number;
}

/** A station as read from one source, already normalized. */
export interface SourceStation {
  source: 'ocm' | 'osm';
  sourceId: string; // OCM: numeric id as string; OSM: 'node/123'
  name: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  lat: number;
  lon: number;
  operator: string | null;
  /** Names used to compare operators during deduplication (operator, brand, network). */
  operatorKeys: string[];
  access: Access;
  connectors: Connector[];
}

/** A station after merging the sources: what goes into the `stations` table. */
export interface MergedStation {
  name: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  lat: number;
  lon: number;
  operator: string | null;
  maxPowerKw: number | null;
  access: Access;
  ocmId: number | null;
  osmId: string | null;
  connectors: Connector[];
}

export interface Env {
  DB: D1Database;
  OCM_API_KEY?: string;
  /** Comma-separated: 'ocm,osm' (default). Development only. */
  SYNC_SOURCES?: string;
  /** Comma-separated ISO 3166-2 codes to limit OSM to some regions. Development only. */
  SYNC_OSM_REGIONS?: string;
  /** How many stale OSM regions to refresh per run (regions never fetched are always fetched). */
  OSM_REGIONS_PER_RUN?: string;
  /** Comma-separated Overpass endpoints, tried in order. */
  OVERPASS_URLS?: string;
}
