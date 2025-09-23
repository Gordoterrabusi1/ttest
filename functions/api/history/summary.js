// functions/api/history/summary.js
// GET /api/history/summary — resumen rápido de retiros (sin JOINs)

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function dbFromEnv(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error('D1 binding not found.');
  }
  return db;
}

// Optional: from/to dates (YYYY-MM-DD) and side filter
export async function onRequestGet({ request, env }) {
  try {
    const DB = dbFromEnv(env);
    const u = new URL(request.url);
    const from = (u.searchParams.get('from') || '').trim();
    const to   = (u.searchParams.get('to')   || '').trim();
    const side = (u.searchParams.get('side') || '').toLowerCase();

    const where = [];
    const binds = [];
    if (from) { where.push("date(hb.created_at) >= date(?)"); binds.push(from); }
    if (to)   { where.push("date(hb.created_at) <= date(?)"); binds.push(to); }
    if (side === 'local' || side === 'online') { where.push("hw.side = ?"); binds.push(side); }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";

    const sql = `
      SELECT 
        COALESCE(SUM(CASE WHEN hw.side='local'  THEN hw.qty END), 0)  AS sumLocal,
        COALESCE(SUM(CASE WHEN hw.side='online' THEN hw.qty END), 0)  AS sumOnline,
        COUNT(DISTINCT hb.batch_id) AS totalBatches
      FROM history_batches hb
      LEFT JOIN history_withdrawals hw ON hw.batch_id = hb.batch_id
      ${whereSql};
    `;
    const row = await DB.prepare(sql).bind(...binds).first();
    return json({ ok:true, summary: {
      sumLocal: Number(row?.sumLocal || 0),
      sumOnline: Number(row?.sumOnline || 0),
      totalBatches: Number(row?.totalBatches || 0)
    }});
  } catch (err) {
    return json({ ok:false, error:String(err) }, 500);
  }
}

