-- Carica Qui: initial schema.

-- Charging stations, merged from Open Charge Map and OpenStreetMap.
-- The internal id is stable across syncs: reports point to it.
-- Kept lean for the D1 free plan (every index costs one extra row written):
-- ocm_id/osm_id uniqueness is enforced by the sync, connectors live in a JSON column.
CREATE TABLE stations (
  id           INTEGER PRIMARY KEY,
  name         TEXT,
  address      TEXT,
  city         TEXT,
  province     TEXT,
  lat          REAL NOT NULL,
  lon          REAL NOT NULL,
  operator     TEXT,
  max_power_kw REAL,
  access       TEXT NOT NULL DEFAULT 'public' CHECK (access IN ('public', 'membership')),
  connectors   TEXT NOT NULL DEFAULT '[]', -- JSON: [{"type":"ccs","powerKw":150,"quantity":2}], type in type2|ccs|chademo|other
  ocm_id       INTEGER,
  osm_id       TEXT,                   -- 'node/123', 'way/456', 'relation/789'
  data_hash    TEXT,                   -- hash of the synced fields, to skip unchanged rows
  updated_at   TEXT NOT NULL,          -- ISO 8601 UTC
  removed_at   TEXT                    -- set when no source lists the station anymore
);
CREATE INDEX idx_stations_lat_lon ON stations (lat, lon);

CREATE TABLE reports (
  id         INTEGER PRIMARY KEY,
  station_id INTEGER NOT NULL REFERENCES stations (id),
  user_hash  TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('working', 'broken', 'never_activated', 'occupied')),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_reports_station ON reports (station_id, created_at);
CREATE INDEX idx_reports_user ON reports (user_hash, created_at);

CREATE TABLE users (
  user_hash  TEXT PRIMARY KEY,         -- salted hash of the Telegram id
  filters    TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

-- Last good OpenStreetMap snapshot per Italian region (base64 of gzipped JSON
-- of normalized stations), so a failed Overpass query keeps the previous data.
CREATE TABLE sync_osm_regions (
  region     TEXT PRIMARY KEY,         -- ISO 3166-2 code, e.g. 'IT-25'
  fetched_at TEXT NOT NULL,
  count      INTEGER NOT NULL,
  data       TEXT NOT NULL
);

CREATE TABLE sync_runs (
  id          INTEGER PRIMARY KEY,
  started_at  TEXT NOT NULL,
  finished_at TEXT,
  status      TEXT NOT NULL CHECK (status IN ('running', 'ok', 'partial', 'skipped', 'error')),
  stats       TEXT                     -- JSON
);
