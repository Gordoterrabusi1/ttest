// GET /api/items/lookup?articulo=83918&corte=6219&nombre=BUZO%20PRUEBA
// Devuelve { found:true, id } si existe un item exacto (por código, corte y nombre)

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

export async function onRequestGet({ env, request }) {
  const db = dbFromEnv(env);
  const url = new URL(request.url);
  const articulo = url.searchParams.get('articulo') || '';
  const corte    = url.searchParams.get('corte') || '';
  const nombre   = url.searchParams.get('nombre') || '';
  if (!articulo || !nombre) return json({ found:false });
  const row = await db.prepare(
    `SELECT id
       FROM items
      WHERE code = ?
        AND ( (? = '' AND (corte IS NULL OR corte = '')) OR corte = ? )
        AND UPPER(name) = UPPER(?)
      LIMIT 1`
  ).bind(articulo, corte, corte, nombre).first();
  if (row?.id) return json({ found:true, id: row.id });
  return json({ found:false });
}