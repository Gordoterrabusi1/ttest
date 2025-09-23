// functions/api/items/index.js
// Colección de artículos (D1-first)
// - GET  /api/items: lista con filtros, orden, paginación y KPIs
// - POST /api/items: alta de artículo (con cantidades opcionales; merge para sumar)

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/* Binding unificado: DB | INVENTARIO_DB | inventario_paez */
function dbFromEnv(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error(
      'D1 binding not found. Configurá [[d1_databases]] con binding = "DB" (o INVENTARIO_DB / inventario_paez) en wrangler.toml'
    );
  }
  return db;
}

/* Normalizar etiqueta */
function normLabel(raw) {
  const l = String(raw || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICIÓN") return "REPOSICION";
  return "NUEVO";
}

/* Parsear parámetros de consulta */
function parseIntSafe(v, def) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
}

function parseQuery(url) {
  const u = new URL(url);
  const q = u.searchParams.get("q") || "";
  const labelRaw = u.searchParams.get("label");
  const label = labelRaw ? normLabel(labelRaw) : null;
  const page = parseIntSafe(u.searchParams.get("page"), 1);
  const limit = parseIntSafe(u.searchParams.get("limit"), 50);
  const sort = (u.searchParams.get("sort") || "name").toLowerCase();
  const dir = (u.searchParams.get("dir") || "asc").toLowerCase();
  return { q, label, page, limit, sort, dir };
}

function buildFilters({ q, label }) {
  const where = [];
  const binds = [];
  if (q && q.trim()) {
    const like = `%${q.trim().toLowerCase()}%`;
    where.push(
      "(LOWER(i.name) LIKE ? OR LOWER(i.code) LIKE ? OR LOWER(i.corte) LIKE ? OR LOWER(i.label) LIKE ?)"
    );
    binds.push(like, like, like, like);
  }
  if (label) {
    where.push("UPPER(TRIM(i.label)) = ?");
    binds.push(label);
  }
  // Exclude soft-deleted items marked with the special 'DELETED' label. This
  // condition is always applied so that such items never appear on the
  // dashboard or in summaries. Soft-deleted rows remain only for
  // preserving history.
  where.push("UPPER(TRIM(i.label)) != 'DELETED'");
  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  return { whereSql, binds };
}

function buildOrder(sort, dir) {
  const direction = dir === "desc" ? "DESC" : "ASC";
  switch (sort) {
    case "code":
      return `ORDER BY UPPER(i.code) ${direction}, UPPER(i.name) ASC`;
    case "label":
      return `ORDER BY UPPER(i.label) ${direction}, UPPER(i.name) ASC`;
    case "local":
      return `ORDER BY local_total ${direction}, online_total ${direction}, UPPER(i.name) ASC`;
    case "online":
      return `ORDER BY online_total ${direction}, local_total ${direction}, UPPER(i.name) ASC`;
    case "total":
      return `ORDER BY (local_total + online_total) ${direction}, UPPER(i.name) ASC`;
    case "created":
      return `ORDER BY datetime(i.created_at) ${direction}, UPPER(i.name) ASC`;
    case "name":
    default:
      return `ORDER BY UPPER(i.name) ${direction}`;
  }
}

/* ----------------------- GET /api/items ----------------------- */
export async function onRequestGet({ request, env }) {
  try {
    const DB = dbFromEnv(env);
    const { q, label, page, limit, sort, dir } = parseQuery(request.url);
    const { whereSql, binds } = buildFilters({ q, label });
    const orderSql = buildOrder(sort, dir);
    const offset = (page - 1) * limit;

    // Lista con totales por artículo (local/online)
    const listSQL = `
      SELECT
        i.id,
        i.name,
        i.code,
        i.corte,
        i.created_at,
        UPPER(TRIM(i.label)) AS label,
        COALESCE(SUM(q.local_qty), 0)  AS local_total,
        COALESCE(SUM(q.online_qty), 0) AS online_total
      FROM items i
      LEFT JOIN quantities q ON q.item_id = i.id
      ${whereSql}
      GROUP BY i.id
      ${orderSql}
      LIMIT ? OFFSET ?;
    `;
    const listRes = await DB.prepare(listSQL).bind(...binds, limit, offset).all();
    const items = (listRes.results || []).map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      corte: r.corte,
      created_at: r.created_at,
      label: normLabel(r.label),
      local_total: Number(r.local_total || 0),
      online_total: Number(r.online_total || 0),
    }));

    // Totales globales (respecto a los filtros aplicados)
    const totalItemsSQL = `
      SELECT COUNT(*) AS cnt
      FROM (
        SELECT i.id
        FROM items i
        ${whereSql}
        GROUP BY i.id
      ) t;
    `;
    const totalItems = (await DB.prepare(totalItemsSQL).bind(...binds).first())?.cnt || 0;

    const sumsSQL = `
      SELECT
        COALESCE(SUM(q.local_qty), 0)  AS stockLocal,
        COALESCE(SUM(q.online_qty), 0) AS stockOnline
      FROM items i
      LEFT JOIN quantities q ON q.item_id = i.id
      ${whereSql};
    `;
    const sumsRow = await DB.prepare(sumsSQL).bind(...binds).first();
    const stockLocal = Number(sumsRow?.stockLocal || 0);
    const stockOnline = Number(sumsRow?.stockOnline || 0);
    const stockTotal = stockLocal + stockOnline;

    // Conteo por etiqueta (con filtros)
    const labelsSQL = `
      SELECT
        SUM(CASE WHEN UPPER(TRIM(i.label)) = 'NUEVO'       THEN 1 ELSE 0 END) AS nuevo,
        SUM(CASE WHEN UPPER(TRIM(i.label)) = 'REPOSICION'  THEN 1 ELSE 0 END) AS reposicion,
        SUM(CASE WHEN UPPER(TRIM(i.label)) = 'STOCK'       THEN 1 ELSE 0 END) AS stock
      FROM (
        SELECT i.id, i.label
        FROM items i
        ${whereSql}
        GROUP BY i.id
      ) i;
    `;
    const lbls = await DB.prepare(labelsSQL).bind(...binds).first();

    // Total de filas (para paginación)
    const countSQL = `
      SELECT COUNT(*) AS totalRows
      FROM (
        SELECT i.id
        FROM items i
        ${whereSql}
        GROUP BY i.id
      ) t;
    `;
    const totalRows = (await DB.prepare(countSQL).bind(...binds).first())?.totalRows || 0;

    return json({
      items,
      page,
      limit,
      total: totalRows,
      summary: {
        totalItems: Number(totalItems || 0),
        stockLocal,
        stockOnline,
        stockTotal,
        labels: {
          NUEVO: Number(lbls?.nuevo || 0),
          REPOSICION: Number(lbls?.reposicion || 0),
          STOCK: Number(lbls?.stock || 0),
        },
      },
      filters: { q, label, sort, dir },
    });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
}

/* ----------------------- POST /api/items -----------------------
Body esperado (JSON):
{
  "name": "BUZO LIZZY",
  "code": "84861",                // opcional
  "corte": "6340",                // opcional
  "label": "Nuevo|Reposicion|Stock",
  "merge": false,                 // si true y existe duplicado, suma cantidades
  "quantities": {                 // opcional
    "NEGRO": {
      "S": {"local": 10, "online": 5},
      "M": {"local": 7,  "online": 2}
    },
    "BLANCO": {
      "S": {"local": 3,  "online": 1}
    }
  }
}
----------------------------------------------------------------- */
export async function onRequestPost({ request, env }) {
  try {
    const DB = dbFromEnv(env);
    let body = {};
    try { body = await request.json(); } catch { body = {}; }

    const name  = String(body.name || "").trim();
    const code  = String(body.code || "").trim();
    const corte = String(body.corte || "").trim();
    const label = normLabel(body.label);
    const merge = Boolean(body.merge);
    // Persist the canonical list of colours and sizes (uppercased and trimmed) so
    // that the ordering chosen by the user is not lost. These are stored as
    // JSON strings in the `items` table and parsed on retrieval. If these
    // properties are missing or invalid we default to empty arrays.
    let coloursArr = [];
    let sizesArr   = [];
    if (Array.isArray(body.colours)) {
      coloursArr = body.colours.map(c => String(c || '').trim()).filter(Boolean);
    }
    if (Array.isArray(body.sizes)) {
      sizesArr = body.sizes.map(s => String(s || '').trim()).filter(Boolean);
    }
    const coloursJson = JSON.stringify(coloursArr);
    const sizesJson   = JSON.stringify(sizesArr);
    // Surtidos enviados desde el formulario (solo para local). Clamp to >= 0.
    let surtidosVal = 0;
    if (body.surtidos !== undefined) {
      const n = Number(body.surtidos);
      surtidosVal = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }

    if (!name) return json({ ok: false, error: "name required" }, 400);

    // Duplicado por name (sin distinguir corte/código) o por (code, corte)
    // La base de datos define un índice único sobre `name` (ignora mayúsculas/minúsculas)
    // y otro índice único sobre (code, IFNULL(corte,'')). Por lo tanto debemos
    // detectar cualquiera de estos duplicados antes de intentar insertar.
    const dupNameRow = await DB.prepare(
      "SELECT id FROM items WHERE UPPER(name) = UPPER(?)"
    ).bind(name).first();
    const dupCodeRow = await DB.prepare(
      "SELECT id FROM items WHERE UPPER(code) = UPPER(?) AND UPPER(IFNULL(corte,'')) = UPPER(IFNULL(?, ''))"
    ).bind(code, corte).first();

    let itemId;

    // Si existe un duplicado por nombre o por código/corte y no se solicitó merge,
    // devolvemos un error de duplicado. El cliente puede decidir qué hacer.
    if ((dupNameRow || dupCodeRow) && !merge) {
      const existing = dupNameRow?.id || dupCodeRow?.id;
      return json({ ok: false, error: "duplicate", existingId: existing }, 409);
    }

    // Si hay duplicado y merge=true, usamos el id existente. Priorizamos la
    // coincidencia por nombre; si no existe, usamos la coincidencia por código/corte.
    const dupRow = dupNameRow || dupCodeRow;
    if (dupRow && merge) {
      itemId = dupRow.id;
      // When merging, update the label if provided. Also update the stored
      // colours/sizes and surtidos if the caller supplied them. We only
      // overwrite these fields when values are provided in the payload to
      // preserve existing metadata by default.
      const updates = [];
      const binds   = [];
      if (body.label) {
        updates.push('label = ?');
        binds.push(label);
      }
      if (coloursArr.length) {
        updates.push('colours = ?');
        binds.push(coloursJson);
      }
      if (sizesArr.length) {
        updates.push('sizes = ?');
        binds.push(sizesJson);
      }
      if (body.surtidos !== undefined) {
        updates.push('surtidos_local = ?');
        binds.push(surtidosVal);
      }
      if (updates.length) {
        await DB.prepare(`UPDATE items SET ${updates.join(', ')} WHERE id = ?`).bind(...binds, itemId).run();
      }
    } else {
      // No duplicados, procedemos a insertar
      const ins = await DB.prepare(
        "INSERT INTO items (name, code, corte, label, colours, sizes, surtidos_local) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(name, code, corte, label, coloursJson, sizesJson, surtidosVal).run();
      itemId = ins?.meta?.last_row_id;
    }

    // Indicador de si se trató de un merge sobre un duplicado existente. Se usa
    // para devolver un código 200 en vez de 201 cuando la operación fue una
    // actualización y no una creación nueva. `dupRow` está definido si
    // encontramos un duplicado previamente.
    const isDup = Boolean(dupRow) && merge;

    // Cargar cantidades si vinieron
    if (itemId && body.quantities && typeof body.quantities === "object") {
      for (const colour of Object.keys(body.quantities)) {
        const sizesMap = body.quantities[colour] || {};
        for (const size of Object.keys(sizesMap)) {
          const o = sizesMap[size] || {};
          const local  = Number(o.local  ?? 0);
          const online = Number(o.online ?? 0);
          const exists = await DB.prepare(
            "SELECT 1 FROM quantities WHERE item_id = ? AND colour = ? AND size = ?"
          ).bind(itemId, colour, size).first();

          if (exists && merge) {
            await DB.prepare(
              "UPDATE quantities SET local_qty = local_qty + ?, online_qty = online_qty + ? WHERE item_id = ? AND colour = ? AND size = ?"
            ).bind(local, online, itemId, colour, size).run();
          } else if (exists && !merge) {
            await DB.prepare(
              "UPDATE quantities SET local_qty = ?, online_qty = ? WHERE item_id = ? AND colour = ? AND size = ?"
            ).bind(local, online, itemId, colour, size).run();
          } else {
            await DB.prepare(
              "INSERT INTO quantities (item_id, colour, size, local_qty, online_qty) VALUES (?, ?, ?, ?, ?)"
            ).bind(itemId, colour, size, local, online).run();
          }
        }
      }
    }

    return json({ ok: true, id: itemId }, isDup ? 200 : 201);
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
}
