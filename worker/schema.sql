CREATE TABLE IF NOT EXISTS reactions (
  id INTEGER PRIMARY KEY,
  page TEXT NOT NULL,
  reaction TEXT NOT NULL,
  ip_day_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (page, ip_day_hash)
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY,
  page TEXT NOT NULL,
  body TEXT NOT NULL,
  contact TEXT,
  ip_day_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS notes_ip_day_hash ON notes (ip_day_hash);
