-- schema.sql adaptado
PRAGMA foreign_keys = ON;

-- -------------------------
-- ITEMS (main table)
-- -------------------------
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  corte TEXT NOT NULL DEFAULT '',
  label TEXT,
  colours TEXT,
  sizes TEXT,
  surtidos_local INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (code, corte)
);

-- ... resto del esquema original ...
