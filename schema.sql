-- schema.sql adaptado
PRAGMA foreign_keys = ON;

-- ---------------------------
-- ITEMS (main table)
-- ---------------------------
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  -- corte ahora es NOT NULL con valor por defecto '' para evitar expresiones
  -- en restricciones únicas y poder usar (code, corte) directamente.
  corte TEXT NOT NULL DEFAULT '',
  label TEXT,
  colours TEXT,
  sizes TEXT,
  surtidos_local INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  -- Evitamos expresiones en UNIQUE constraints.  Mantenemos la unicidad por
  -- (code, corte) directamente y movemos la unicidad por name NOCASE a un
  -- índice único separado más abajo.
  UNIQUE (code, corte)
);

-- Unicidad por nombre sin distinguir mayúsculas/minúsculas mediante índice
-- único con colación NOCASE (válido en SQLite y D1) en lugar de usar una
-- UNIQUE constraint con COLLATE, que puede dar error al exportar.
CREATE UNIQUE INDEX IF NOT EXISTS ux_items_name_nocase
  ON items(name COLLATE NOCASE);

-- ---------------------------
-- QUANTITIES (item stock)
-- colour vs color: la columna real es 'colour'
-- ---------------------------
CREATE TABLE IF NOT EXISTS quantities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  colour TEXT NOT NULL,
  size TEXT NOT NULL,
  local_qty  INTEGER NOT NULL,
  online_qty INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quantities_item ON quantities(item_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_quantities_item_colour_size
  ON quantities(item_id, colour, size);

-- ---------------------------
-- OLD withdrawals (legacy)
-- ---------------------------
CREATE TABLE IF NOT EXISTS withdrawals (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id    INTEGER NOT NULL,
  side       TEXT NOT NULL CHECK (side IN ('local','online')),
  colour     TEXT,
  size       TEXT,
  qty        INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  batch_id   TEXT
);
CREATE INDEX IF NOT EXISTS idx_withdrawals_batch ON withdrawals(batch_id);
CREATE INDEX IF NOT EXISTS idx_withdrawals_item  ON withdrawals(item_id, created_at DESC);

-- ---------------------------
-- WEEKLY (lista semanal)
-- ---------------------------
CREATE TABLE IF NOT EXISTS weekly_batches (
  id TEXT PRIMARY KEY,
  range_title TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%S','now'))
);
CREATE TABLE IF NOT EXISTS weekly_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id TEXT NOT NULL,
  dia TEXT,
  articulo TEXT,
  corte TEXT,
  nombre TEXT,
  clase TEXT,
  piso TEXT,
  local TEXT,
  online TEXT,
  repo INTEGER DEFAULT 0,
  FOREIGN KEY (batch_id) REFERENCES weekly_batches(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_weekly_rows_batch ON weekly_rows(batch_id);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_weekly_rows_per_batch
  ON weekly_rows(batch_id, articulo, COALESCE(corte,''), UPPER(nombre));

-- ---------------------------
-- NEW HISTORIAL (batches and lines)
-- ---------------------------
CREATE TABLE IF NOT EXISTS history_batches (
  batch_id       TEXT PRIMARY KEY,
  -- Keep a reference to the original item if it still exists. We no longer
  -- require this field to be NOT NULL because an item can be removed while
  -- its history should remain intact. When an item is deleted the foreign
  -- key will automatically set this field to NULL instead of deleting the
  -- history row.
  item_id        INTEGER,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  surtidos_local INTEGER NOT NULL DEFAULT 0,
  -- Store denormalised item metadata to ensure history survives even when the
  -- corresponding item has been deleted. These fields mirror those in the
  -- `items` table at the moment the withdrawal was recorded.
  item_name      TEXT,
  item_code      TEXT,
  item_corte     TEXT,
  item_label     TEXT,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS ix_history_batches_item_id
  ON history_batches(item_id);
CREATE INDEX IF NOT EXISTS ix_history_batches_created_at
  ON history_batches(created_at);

CREATE TABLE IF NOT EXISTS history_withdrawals (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id  TEXT NOT NULL,
  side      TEXT NOT NULL CHECK (side IN ('local','online')),
  color     TEXT NOT NULL,
  size      TEXT NOT NULL,
  qty       INTEGER NOT NULL CHECK (qty >= 0),
  FOREIGN KEY (batch_id) REFERENCES history_batches(batch_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_history_withdrawals_batch
  ON history_withdrawals(batch_id);
CREATE INDEX IF NOT EXISTS ix_history_withdrawals_side_batch
  ON history_withdrawals(side, batch_id);
CREATE INDEX IF NOT EXISTS ix_history_withdrawals_detail
  ON history_withdrawals(batch_id, side, color, size);
