// functions/api/history/index.js
// Lista paginada de retiros con filtros (D1-first)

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

function parseIntSafe(v, def) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
}

function parseQuery(url) {
  const u = new URL(url);
  const q = (u.searchParams.get("q") || "").trim();
  const itemId = u.searchParams.get("itemId");
  const side = (u.searchParams.get("side") || "").toLowerCase();
  const from = (u.searchParams.get("from") || "").trim(); // YYYY-MM-DD
  const to   = (u.searchParams.get("to")   || "").trim(); // YYYY-MM-DD
  const page = parseIntSafe(u.searchParams.get("page"), 1);
  const limit= parseIntSafe(u.searchParams.get("limit"),20);
  return { q, itemId: itemId ? Number(itemId) : null, side, from, to, page, limit };
}

function buildFilters({ q, itemId, side, from, to }) {
  const where = [];
  const binds = [];
  if (q) {
    const like = `%${q.toLowerCase()}%`;
    // Filter by name/code/corte either from the items table or from the
    // denormalised fields stored in history_batches. COALESCE chooses the
    // first non-null value between the two sources.
    where.push("(LOWER(COALESCE(i.name, hb.item_name)) LIKE ? OR LOWER(COALESCE(i.code, hb.item_code)) LIKE ? OR LOWER(COALESCE(i.corte, hb.item_corte)) LIKE ?)");
    binds.push(like, like, like);
  }
  if (itemId && Number.isFinite(itemId)) {
    where.push("hb.item_id = ?");
    binds.push(itemId);
  }
  if (from) {
    where.push("date(hb.created_at) >= date(?)");
    binds.push(from);
  }
  if (to) {
    where.push("date(hb.created_at) <= date(?)");
    binds.push(to);
  }
  if (side === "local" || side === "online") {
    where.push("EXISTS (SELECT 1 FROM history_withdrawals hw2 WHERE hw2.batch_id = hb.batch_id AND hw2.side = ?)");
    binds.push(side);
  }
  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  return { whereSql, binds };
}

/* GET /api/history */
export async function onRequestGet({ request, env }) {
  try {
    const DB = dbFromEnv(env);
    const { q, itemId, side, from, to, page, limit } = parseQuery(request.url);
    const { whereSql, binds } = buildFilters({ q, itemId, side, from, to });
    const offset = (page - 1) * limit;

    // Lista de batches con totales por lado y item info
    // Fast path: usar sólo campos denormalizados de hb.* (sin JOIN a items)
    const listSQL = `
      SELECT hb.batch_id, hb.created_at, hb.surtidos_local,
             hb.item_id AS hb_item_id,
             COALESCE(hb.item_name,'')  AS item_name,
             COALESCE(hb.item_code,'')  AS item_code,
             COALESCE(hb.item_corte,'') AS item_corte,
             COALESCE(SUM(CASE WHEN hw.side='local'  THEN hw.qty END), 0) AS local_qty,
             COALESCE(SUM(CASE WHEN hw.side='online' THEN hw.qty END), 0) AS online_qty,
             COALESCE(SUM(hw.qty), 0) AS total_qty
      FROM history_batches hb
      LEFT JOIN history_withdrawals hw ON hw.batch_id = hb.batch_id
      ${whereSql}
      GROUP BY hb.batch_id
      ORDER BY hb.created_at DESC
      LIMIT ? OFFSET ?;
    `;
    const rows = (await DB.prepare(listSQL).bind(...binds, limit, offset).all()).results || [];
    const items = rows.map(r => ({
      batch_id: r.batch_id,
      created_at: r.created_at,
      surtidos_local: Number(r.surtidos_local||0),
      item: {
        id: r.hb_item_id ?? r.item_id ?? null,
        name: r.item_name || '',
        code: r.item_code || '',
        corte: r.item_corte || ''
      },
      local_qty: Number(r.local_qty||0),
      online_qty: Number(r.online_qty||0),
      total_qty: Number(r.total_qty||0)
    }));

    // Total de batches (para paginación)
    const countSQL = `
      SELECT COUNT(*) AS total
      FROM (
        SELECT hb.batch_id
        FROM history_batches hb
        LEFT JOIN history_withdrawals hw ON hw.batch_id = hb.batch_id
        ${whereSql}
        GROUP BY hb.batch_id
      ) t;
    `;
    const tot = (await DB.prepare(countSQL).bind(...binds).first())?.total || 0;

    // Summary (suma de cantidades por lado) en el rango filtrado
    const summarySQL = `
      SELECT
        COUNT(DISTINCT hb.batch_id) AS totalBatches,
        COALESCE(SUM(CASE WHEN hw.side='local'  THEN hw.qty END), 0) AS sumLocal,
        COALESCE(SUM(CASE WHEN hw.side='online' THEN hw.qty END), 0) AS sumOnline,
        COALESCE(SUM(hw.qty), 0) AS sumTotal
      FROM history_batches hb
      LEFT JOIN history_withdrawals hw ON hw.batch_id = hb.batch_id
      ${whereSql};
    `;
    const srow = await DB.prepare(summarySQL).bind(...binds).first();

    return json({
      items,
      page,
      limit,
      total: Number(tot||0),
      summary: {
        totalBatches: Number(srow?.totalBatches||0),
        sumLocal: Number(srow?.sumLocal||0),
        sumOnline: Number(srow?.sumOnline||0),
        sumTotal: Number(srow?.sumTotal||0),
      },
      filters: { q, itemId, side, from, to },
    });
  } catch(err) {
    return json({ ok:false, error:String(err) }, 500);
  }
}
