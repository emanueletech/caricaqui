-- Day of the last use (Europe/Rome, YYYY-MM-DD, never the time): anonymous counts of active users.
ALTER TABLE users ADD COLUMN last_seen TEXT;

CREATE INDEX idx_users_last_seen ON users (last_seen);
