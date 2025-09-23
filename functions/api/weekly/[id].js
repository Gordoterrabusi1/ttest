// PUT    /api/weekly/:id   -> reemplaza todas las filas del batch (edición)
// DELETE /api/weekly/:id   -> borra el batch completo

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' }
  });

function dbFromEnv(env) {
  const db = env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('D1 binding not found. Expected INVENTARIO_DB or inventario_paez.');
  }
  return db;
}

// Normalizador para detectar duplicados
const normKey = (a,c,n) =>
  `${String(a||'').trim()}|||${String(c||'').trim()}|||${String(n||'').trim().toUpperCase()}`;

export async function onRequestPut({ env, params, request }) {
  const db = dbFromEnv(env);
  const batchId = params.id;
  let body;
  try { body = await request.json(); } catch { return json({ error:'JSON inválido' }, 400); }
  const rows = Array.isArray(body?.rows) ? body.rows : [];
  const range = typeof body?.range === 'string' ? body.range : undefined;

  if (!rows.length) return json({ error:'No hay filas para actualizar' }, 400);
  const seen = new Set(); const dups = [];
  for (const r of rows) {
    const key = normKey(r.articulo, r.corte, r.nombre);
    if (seen.has(key)) dups.push({ articulo:r.articulo, corte:r.corte||'', nombre:r.nombre });
    else seen.add(key);
  }
  if (dups.length) return json({ error:'Duplicados detectados', duplicates: dups }, 400);
  const stmts = [];
  if (typeof range === 'string') {
    stmts.push(db.prepare(`UPDATE weekly_batches SET range_title = ? WHERE id = ?`).bind(range, batchId));
  }
  // Borrar filas actuales y reinsertar
  stmts.push(db.prepare(`DELETE FROM weekly_rows WHERE batch_id = ?`).bind(batchId));
  for (const r of rows) {
    stmts.push(
      db.prepare(
        `INSERT INTO weekly_rows
         (batch_id, dia, articulo, corte, nombre, clase, piso, local, online, repo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        batchId,
        String(r.dia||''), String(r.articulo||''), String(r.corte||''),
        String(r.nombre||''), String(r.clase||''), String(r.piso||''),
        String(r.local||''), String(r.online||''), (r.repo?1:0)
      )
    );
  }
  try { await db.batch(stmts); return json({ ok:true }); }
  catch(e){ return json({ error:String(e?.message || e) }, 500); }
}

export async function onRequestDelete({ env, params }) {
  const db = dbFromEnv(env);
  const batchId = params.id;
  try {
    await db.prepare(`DELETE FROM weekly_batches WHERE id = ?`).bind(batchId).run();
    return json({ ok:true });
  } catch (e) {
    return json({ error:String(e?.message || e) }, 500);
  }
}