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

/** Value bound to a SQL parameter. */
export type SqlValue = string | number | null;

/** The subset of the D1 client API the sync uses, implemented for local SQLite and the D1 REST API. */
export interface Stmt {
  bind(...values: SqlValue[]): Stmt;
}

export interface Db {
  prepare(sql: string): Stmt;
  all<T>(stmt: Stmt): Promise<T[]>;
  /** Runs the statements in one transaction. */
  batch(stmts: Stmt[]): Promise<void>;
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
