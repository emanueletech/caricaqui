-- Carica Qui: initial schema.

-- Charging stations, merged from Open Charge Map and OpenStreetMap.
-- The internal id is stable across syncs: reports point to it.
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
  ocm_id       INTEGER UNIQUE,
  osm_id       TEXT UNIQUE,            -- 'node/123', 'way/456', 'relation/789'
  data_hash    TEXT,                   -- hash of the synced fields, to skip unchanged rows
  updated_at   TEXT NOT NULL,          -- ISO 8601 UTC
  removed_at   TEXT                    -- set when no source lists the station anymore
);
CREATE INDEX idx_stations_lat_lon ON stations (lat, lon);

CREATE TABLE connectors (
  id         INTEGER PRIMARY KEY,
  station_id INTEGER NOT NULL REFERENCES stations (id) ON DELETE CASCADE,
  type       TEXT NOT NULL CHECK (type IN ('type2', 'ccs', 'chademo', 'other')),
  power_kw   REAL,
  quantity   INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_connectors_station ON connectors (station_id);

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

-- Last good OpenStreetMap snapshot per Italian region (gzipped JSON of
-- normalized stations), so a failed Overpass query keeps the previous data.
CREATE TABLE sync_osm_regions (
  region     TEXT PRIMARY KEY,         -- ISO 3166-2 code, e.g. 'IT-25'
  fetched_at TEXT NOT NULL,
  count      INTEGER NOT NULL,
  data       BLOB NOT NULL
);

CREATE TABLE sync_runs (
  id          INTEGER PRIMARY KEY,
  started_at  TEXT NOT NULL,
  finished_at TEXT,
  status      TEXT NOT NULL CHECK (status IN ('running', 'ok', 'skipped', 'error')),
  stats       TEXT                     -- JSON
);
