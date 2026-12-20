-- New report type 'partial': some plugs are broken, the others work. SQLite cannot change a CHECK,
-- so the table is rebuilt with the same rows and ids.
CREATE TABLE reports_new (
  id         INTEGER PRIMARY KEY,
  station_id INTEGER NOT NULL REFERENCES stations (id),
  user_hash  TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('working', 'partial', 'broken', 'never_activated', 'occupied')),
  created_at TEXT NOT NULL
);

INSERT INTO reports_new (id, station_id, user_hash, type, created_at)
SELECT id, station_id, user_hash, type, created_at FROM reports;

DROP TABLE reports;

ALTER TABLE reports_new RENAME TO reports;

CREATE INDEX idx_reports_station ON reports (station_id, created_at);

CREATE INDEX idx_reports_user ON reports (user_hash, created_at);
