// GET  /api/weekly             -> devuelve el último batch guardado (si existe)
// POST /api/weekly             -> crea un batch nuevo (valida duplicados)

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' }
  });

function dbFromEnv(env) {
  // Permite acceder al binding D1 bajo diferentes nombres posibles
  const db = env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('D1 binding not found. Expected INVENTARIO_DB or inventario_paez.');
  }
  return db;
}

// Normaliza la clave para detectar duplicados: articulo|corte|nombre
const normKey = (a,c,n) =>
  `${String(a||'').trim()}|||${String(c||'').trim()}|||${String(n||'').trim().toUpperCase()}`;

export async function onRequestGet({ env }) {
  const db = dbFromEnv(env);
  const batch = await db.prepare(
    `SELECT id, range_title, created_at
       FROM weekly_batches
   ORDER BY datetime(created_at) DESC
      LIMIT 1`
  ).first();

  if (!batch) return json({ ok: true, batch: null, rows: [] });

  const rows = (await db.prepare(
    `SELECT id, dia, articulo, corte, nombre, clase, piso, local, online, repo
       FROM weekly_rows
      WHERE batch_id = ?
   ORDER BY id`
  ).bind(batch.id).all()).results || [];

  return json({ ok: true, batch, rows });
}

export async function onRequestPost({ env, request }) {
  const db = dbFromEnv(env);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'JSON inválido' }, 400); }

  const range = String(body?.range || '').trim();
  const rows  = Array.isArray(body?.rows) ? body.rows : [];

  if (!rows.length) return json({ error: 'No hay filas para guardar' }, 400);

  // Validación de duplicados dentro del mismo batch
  const seen = new Set();
  const dups = [];
  for (const r of rows) {
    const key = normKey(r.articulo, r.corte, r.nombre);
    if (seen.has(key)) dups.push({ articulo: r.articulo, corte: r.corte || '', nombre: r.nombre });
    else seen.add(key);
  }
  if (dups.length) return json({ error: 'Duplicados detectados', duplicates: dups }, 400);

  // Generar ID para el batch
  let batchId;
  try {
    if (globalThis.crypto?.randomUUID) batchId = globalThis.crypto.randomUUID();
  } catch {}
  if (!batchId) batchId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  // Preparar sentencias
  const stmts = [];
  stmts.push(db.prepare(`INSERT INTO weekly_batches (id, range_title) VALUES (?, ?)`).bind(batchId, range));
  for (const r of rows) {
    stmts.push(
      db.prepare(
        `INSERT INTO weekly_rows
         (batch_id, dia, articulo, corte, nombre, clase, piso, local, online, repo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        batchId,
        String(r.dia||''),
        String(r.articulo||''),
        String(r.corte||''),
        String(r.nombre||''),
        String(r.clase||''),
        String(r.piso||''),
        String(r.local||''),
        String(r.online||''),
        (r.repo?1:0)
      )
    );
  }

  try {
    await db.batch(stmts);
    return json({ ok: true, batchId });
  } catch (e) {
    return json({ error: String(e?.message || e) }, 500);
  }
}