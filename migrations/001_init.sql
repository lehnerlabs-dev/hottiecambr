CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  order_id TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  ended_at INTEGER,
  minutes_total INTEGER NOT NULL,
  minutes_used INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS join_tokens (
  jti TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  exp INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  consumed_at INTEGER
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  psp_id TEXT,
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  paid_at INTEGER
);
