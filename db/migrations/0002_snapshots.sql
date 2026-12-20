-- Precomputed payloads served as is by the Worker (e.g. the station list of the Mini App map).
CREATE TABLE snapshots (
  key TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
