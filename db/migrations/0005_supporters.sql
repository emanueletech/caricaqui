-- "Offri un caffè" in Telegram Stars. Payers are known only by the salted hash; the Telegram id
-- needed for a refund comes from the /paysupport request itself and is never stored.
CREATE TABLE star_payments (
  id         INTEGER PRIMARY KEY,
  charge_id  TEXT NOT NULL UNIQUE,      -- telegram_payment_charge_id, needed for refunds
  user_hash  TEXT NOT NULL,
  amount     INTEGER NOT NULL,          -- Stars
  created_at TEXT NOT NULL,
  refunded_at TEXT
);
CREATE INDEX idx_star_payments_user ON star_payments (user_hash);

-- Public supporters list: asked once after the first coffee. The name is kept only when the
-- person chose to be listed ('username' or 'name'); amounts are never shown.
CREATE TABLE supporters (
  user_hash TEXT PRIMARY KEY,
  listing   TEXT NOT NULL CHECK (listing IN ('username', 'name', 'no')),
  name      TEXT
);
