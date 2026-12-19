import type { Access, Connector } from '../../shared/stations.ts';

export type { Access, Connector, ConnectorType } from '../../shared/stations.ts';
export type { Db, SqlValue, Stmt } from '../../shared/db.ts';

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

export interface SyncConfig {
  ocmApiKey?: string;
  /** 'ocm', 'osm' (default both). Development only. */
  sources?: string[];
  /** ISO 3166-2 codes to limit OSM to some regions. Development only. */
  osmRegions?: string[];
  /** How many stale OSM regions to refresh per run (regions never fetched are always fetched). */
  osmRegionsPerRun?: number;
  /** Overpass endpoints, tried in order. */
  overpassUrls?: string[];
  /** Max D1 rows written per run (the free plan allows 100,000 a day per account). */
  writeBudget?: number;
}
