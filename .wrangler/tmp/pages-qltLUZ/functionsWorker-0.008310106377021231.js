var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// api/items/[id]/withdraw/index.js
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json, "json");
function dbFromEnv(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found.");
  }
  return db;
}
__name(dbFromEnv, "dbFromEnv");
function uuid() {
  return typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 10)).toUpperCase();
}
__name(uuid, "uuid");
function clampInt(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}
__name(clampInt, "clampInt");
function normalizeMapFromBody(body) {
  const out = {};
  if (body && typeof body === "object") {
    if (body.withdrawals && typeof body.withdrawals === "object") {
      for (const colour of Object.keys(body.withdrawals)) {
        const sizes = body.withdrawals[colour] || {};
        for (const size of Object.keys(sizes)) {
          const q = clampInt(sizes[size]);
          if (!q) continue;
          if (!out[colour]) out[colour] = {};
          out[colour][size] = (out[colour][size] || 0) + q;
        }
      }
    }
    if (Array.isArray(body.lines)) {
      for (const ln of body.lines) {
        const colour = String(ln?.color || "");
        const size = String(ln?.size || "");
        const q = clampInt(ln?.qty);
        if (!colour || !size || !q) continue;
        if (!out[colour]) out[colour] = {};
        out[colour][size] = (out[colour][size] || 0) + q;
      }
    }
  }
  return out;
}
__name(normalizeMapFromBody, "normalizeMapFromBody");
async function getQuantitiesMap(DB, itemId) {
  const rows = await DB.prepare(
    `SELECT colour AS colour, size,
            COALESCE(local_qty,0)  AS local_qty,
            COALESCE(online_qty,0) AS online_qty
     FROM quantities WHERE item_id=? ORDER BY colour,size`
  ).bind(itemId).all().then((r) => r.results || []);
  const map = {};
  for (const r of rows) {
    const c = String(r.colour || "");
    const s = String(r.size || "");
    if (!map[c]) map[c] = {};
    map[c][s] = { local: Number(r.local_qty || 0), online: Number(r.online_qty || 0) };
  }
  return map;
}
__name(getQuantitiesMap, "getQuantitiesMap");
function computeAllWithdrawals(qMap, side) {
  const out = {};
  for (const c of Object.keys(qMap)) {
    for (const s of Object.keys(qMap[c])) {
      const v = clampInt(qMap[c][s][side] || 0);
      if (!v) continue;
      if (!out[c]) out[c] = {};
      out[c][s] = v;
    }
  }
  return out;
}
__name(computeAllWithdrawals, "computeAllWithdrawals");
function flattenMap(map) {
  const arr = [];
  for (const c of Object.keys(map)) {
    for (const s of Object.keys(map[c])) {
      const qty = clampInt(map[c][s]);
      if (qty) arr.push({ color: c, size: s, qty });
    }
  }
  return arr;
}
__name(flattenMap, "flattenMap");
async function onRequestPost({ request, params, env }) {
  try {
    const DB = dbFromEnv(env);
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json({ ok: false, error: "invalid id" }, 400);
    const body = await request.json().catch(() => ({}));
    const side = String(body?.side || "").toLowerCase();
    const retirarTodo = Boolean(body?.retirarTodo || body?.all);
    if (side !== "local" && side !== "online") return json({ ok: false, error: "invalid side" }, 400);
    let item;
    try {
      item = await DB.prepare(
        "SELECT id, name, code, corte, label, COALESCE(surtidos_local,0) AS surtidos_local FROM items WHERE id = ?"
      ).bind(id).first();
    } catch {
      item = await DB.prepare("SELECT id, name, code, corte, label FROM items WHERE id = ?").bind(id).first();
      item.surtidos_local = 0;
    }
    if (!item) return json({ ok: false, error: "item not found" }, 404);
    const stockMap = await getQuantitiesMap(DB, id);
    const reqMap = retirarTodo ? computeAllWithdrawals(stockMap, side) : normalizeMapFromBody(body);
    const hasAny = Object.keys(reqMap).length && Object.values(reqMap).some((m) => Object.keys(m).length);
    if (!retirarTodo && !hasAny) return json({ ok: false, error: "no withdrawals provided" }, 400);
    let surtidosToWithdraw = 0;
    if (side === "local") {
      if (retirarTodo) {
        surtidosToWithdraw = clampInt(item.surtidos_local || 0);
      } else if (body?.surtidos !== void 0) {
        surtidosToWithdraw = clampInt(body.surtidos);
        if (surtidosToWithdraw > clampInt(item.surtidos_local || 0)) {
          return json({ ok: false, error: "surtidos insufficient" }, 400);
        }
      }
    }
    for (const c of Object.keys(reqMap)) {
      for (const s of Object.keys(reqMap[c] || {})) {
        const want = clampInt(reqMap[c][s]);
        if (!want) continue;
        const have = clampInt(stockMap?.[c]?.[s]?.[side] || 0);
        if (want > have) {
          return json({ ok: false, error: `Stock insuficiente para ${c} ${s} (${side})` }, 400);
        }
      }
    }
    for (const c of Object.keys(reqMap)) {
      for (const s of Object.keys(reqMap[c] || {})) {
        const qty = clampInt(reqMap[c][s]);
        if (!qty) continue;
        const field = side === "local" ? "local_qty" : "online_qty";
        await DB.prepare(
          `UPDATE quantities SET ${field} = ${field} - ? WHERE item_id=? AND colour=? AND size=?`
        ).bind(qty, id, c, s).run();
      }
    }
    if (side === "local" && surtidosToWithdraw > 0) {
      try {
        await DB.prepare("UPDATE items SET surtidos_local = surtidos_local - ? WHERE id = ?").bind(surtidosToWithdraw, id).run();
      } catch {
      }
    }
    const batchId = uuid();
    const itemName = String(item.name || "");
    const itemCode = String(item.code || "");
    const itemCorte = String(item.corte || "");
    const itemLabel = String(item.label || "");
    let inserted = false;
    try {
      await DB.prepare(
        `INSERT INTO history_batches (batch_id, item_id, created_at, surtidos_local, item_name, item_code, item_corte, item_label)
         VALUES (?, ?, DATETIME('now'), ?, ?, ?, ?, ?)`
      ).bind(
        batchId,
        id,
        side === "local" ? surtidosToWithdraw : 0,
        itemName,
        itemCode,
        itemCorte,
        itemLabel
      ).run();
      inserted = true;
    } catch (e) {
    }
    if (!inserted) {
      await DB.prepare(
        "INSERT INTO history_batches (batch_id, item_id, created_at, surtidos_local) VALUES (?, ?, DATETIME('now'), ?)"
      ).bind(batchId, id, side === "local" ? surtidosToWithdraw : 0).run();
    }
    const flat = flattenMap(reqMap);
    for (const ln of flat) {
      await DB.prepare(
        "INSERT INTO history_withdrawals (batch_id, side, color, size, qty) VALUES (?, ?, ?, ?, ?)"
      ).bind(batchId, side, ln.color, ln.size, ln.qty).run();
    }
    return json({ ok: true, batch_id: batchId, removed: { side, items: flat, ...side === "local" ? { surtidos: surtidosToWithdraw } : {} } });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestPost, "onRequestPost");

// api/export/sheets.js
function json2(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json2, "json");
function dbFromEnv2(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error(
      'D1 binding not found. Configur\xE1 [[d1_databases]] con binding = "DB" (o INVENTARIO_DB / inventario_paez).'
    );
  }
  return db;
}
__name(dbFromEnv2, "dbFromEnv");
function labelOf(v) {
  const l = String(v || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICI\xD3N") return "REPOSICION";
  return "NUEVO";
}
__name(labelOf, "labelOf");
async function buildFromDB(env) {
  const DB = dbFromEnv2(env);
  const items = (await DB.prepare(
    "SELECT id,name,code,corte,label,colours,sizes FROM items ORDER BY UPPER(name)"
  ).all()).results || [];
  if (!items.length) {
    return {
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      local: { NUEVO: [], REPOSICION: [], STOCK: [] },
      online: { NUEVO: [], REPOSICION: [], STOCK: [] }
    };
  }
  const qrows = (await DB.prepare(
    `SELECT item_id, colour AS colour, size,
            COALESCE(local_qty,0)  AS local,
            COALESCE(online_qty,0) AS online
     FROM quantities ORDER BY item_id, colour, size`
  ).all()).results || [];
  const blocks = /* @__PURE__ */ new Map();
  for (const it of items) {
    let storedColours = [];
    let storedSizes = [];
    try {
      if (it.colours) {
        const parsed = JSON.parse(it.colours);
        if (Array.isArray(parsed)) storedColours = parsed.map((c) => String(c || "").trim()).filter(Boolean);
      }
    } catch {
    }
    try {
      if (it.sizes) {
        const parsed = JSON.parse(it.sizes);
        if (Array.isArray(parsed)) storedSizes = parsed.map((s) => String(s || "").trim()).filter(Boolean);
      }
    } catch {
    }
    blocks.set(it.id, {
      name: it.name || "",
      code: it.code || "",
      corte: it.corte || "",
      label: labelOf(it.label),
      storedColours,
      storedSizes,
      sizes: /* @__PURE__ */ new Set(),
      colours: /* @__PURE__ */ new Set(),
      qLocal: {},
      qOnline: {}
    });
  }
  for (const r of qrows) {
    if (!blocks.has(r.item_id)) continue;
    const b = blocks.get(r.item_id);
    const c = String(r.colour || "");
    const s = String(r.size || "");
    b.sizes.add(s);
    b.colours.add(c);
    if (!b.qLocal[c]) b.qLocal[c] = {};
    if (!b.qOnline[c]) b.qOnline[c] = {};
    b.qLocal[c][s] = Number(r.local || 0);
    b.qOnline[c][s] = Number(r.online || 0);
  }
  const result = {
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    local: { NUEVO: [], REPOSICION: [], STOCK: [] },
    online: { NUEVO: [], REPOSICION: [], STOCK: [] }
  };
  for (const b of blocks.values()) {
    const colours = [...b.storedColours];
    for (const c of b.colours) {
      if (!colours.includes(c)) colours.push(c);
    }
    const sizes = [...b.storedSizes];
    for (const s of b.sizes) {
      if (!sizes.includes(s)) sizes.push(s);
    }
    let sumLocal = 0;
    colours.forEach((c) => sizes.forEach((sz) => sumLocal += Number(b.qLocal?.[c]?.[sz] || 0)));
    if (sumLocal > 0) {
      const q = {};
      for (const c of colours) {
        q[c] = {};
        for (const s of sizes) q[c][s] = Number(b.qLocal?.[c]?.[s] || 0);
      }
      result.local[b.label].push({ name: b.name, code: b.code, corte: b.corte, label: b.label, sizes, colours, q });
    }
    let sumOn = 0;
    colours.forEach((c) => sizes.forEach((sz) => sumOn += Number(b.qOnline?.[c]?.[sz] || 0)));
    if (sumOn > 0) {
      const q = {};
      for (const c of colours) {
        q[c] = {};
        for (const s of sizes) q[c][s] = Number(b.qOnline?.[c]?.[s] || 0);
      }
      result.online[b.label].push({ name: b.name, code: b.code, corte: b.corte, label: b.label, sizes, colours, q });
    }
  }
  return result;
}
__name(buildFromDB, "buildFromDB");
async function postToScript(env, payload) {
  if (!env.SHEETS_WEBAPP_URL || !env.SHEETS_SECRET) {
    throw new Error("SHEETS_WEBAPP_URL o SHEETS_SECRET no configurados.");
  }
  const res = await fetch(env.SHEETS_WEBAPP_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: env.SHEETS_SECRET, ...payload })
  });
  const text = await res.text();
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    j = null;
  }
  return { ok: res.ok && j?.ok === true, status: res.status, body: text };
}
__name(postToScript, "postToScript");
async function onRequestGet({ env }) {
  try {
    const data = await buildFromDB(env);
    return json2({ ok: true, ...data });
  } catch (err) {
    return json2({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestGet, "onRequestGet");
async function onRequestPost2({ env }) {
  try {
    const data = await buildFromDB(env);
    const pushed = await postToScript(env, data);
    if (!pushed.ok) {
      return json2({ ok: false, status: pushed.status, body: pushed.body }, 500);
    }
    return json2({ ok: true });
  } catch (err) {
    return json2({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestPost2, "onRequestPost");

// api/history/summary.js
function json3(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json3, "json");
function dbFromEnv3(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found.");
  }
  return db;
}
__name(dbFromEnv3, "dbFromEnv");
async function onRequestGet2({ request, env }) {
  try {
    const DB = dbFromEnv3(env);
    const u = new URL(request.url);
    const from = (u.searchParams.get("from") || "").trim();
    const to = (u.searchParams.get("to") || "").trim();
    const side = (u.searchParams.get("side") || "").toLowerCase();
    const where = [];
    const binds = [];
    if (from) {
      where.push("date(hb.created_at) >= date(?)");
      binds.push(from);
    }
    if (to) {
      where.push("date(hb.created_at) <= date(?)");
      binds.push(to);
    }
    if (side === "local" || side === "online") {
      where.push("hw.side = ?");
      binds.push(side);
    }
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
    return json3({ ok: true, summary: {
      sumLocal: Number(row?.sumLocal || 0),
      sumOnline: Number(row?.sumOnline || 0),
      totalBatches: Number(row?.totalBatches || 0)
    } });
  } catch (err) {
    return json3({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestGet2, "onRequestGet");

// api/items/lookup.js
var json4 = /* @__PURE__ */ __name((obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json; charset=utf-8" }
}), "json");
function dbFromEnv4(env) {
  const db = env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found. Expected INVENTARIO_DB or inventario_paez.");
  }
  return db;
}
__name(dbFromEnv4, "dbFromEnv");
async function onRequestGet3({ env, request }) {
  const db = dbFromEnv4(env);
  const url = new URL(request.url);
  const articulo = url.searchParams.get("articulo") || "";
  const corte = url.searchParams.get("corte") || "";
  const nombre = url.searchParams.get("nombre") || "";
  if (!articulo || !nombre) return json4({ found: false });
  const row = await db.prepare(
    `SELECT id
       FROM items
      WHERE code = ?
        AND ( (? = '' AND (corte IS NULL OR corte = '')) OR corte = ? )
        AND UPPER(name) = UPPER(?)
      LIMIT 1`
  ).bind(articulo, corte, corte, nombre).first();
  if (row?.id) return json4({ found: true, id: row.id });
  return json4({ found: false });
}
__name(onRequestGet3, "onRequestGet");

// api/history/[id].js
function json5(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json5, "json");
function dbFromEnv5(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found.");
  }
  return db;
}
__name(dbFromEnv5, "dbFromEnv");
function normLabel(raw) {
  const l = String(raw || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICI\xD3N") return "REPOSICION";
  return "NUEVO";
}
__name(normLabel, "normLabel");
function clampInt2(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}
__name(clampInt2, "clampInt");
async function onRequestGet4({ params, env }) {
  try {
    const DB = dbFromEnv5(env);
    const batchId = String(params?.id || "").trim();
    if (!batchId) return json5({ ok: false, error: "invalid batchId" }, 400);
    let head;
    try {
      head = await DB.prepare(
        `SELECT hb.batch_id, hb.created_at, COALESCE(hb.surtidos_local,0) AS surtidos_local,
                hb.item_id AS hb_item_id,
                COALESCE(hb.item_name,  i.name )  AS item_name,
                COALESCE(hb.item_code,  i.code )  AS item_code,
                COALESCE(hb.item_corte, i.corte)  AS item_corte,
                COALESCE(hb.item_label, i.label)  AS item_label
         FROM history_batches hb
         LEFT JOIN items i ON i.id = hb.item_id
         WHERE hb.batch_id = ?`
      ).bind(batchId).first();
    } catch (err) {
      head = await DB.prepare(
        `SELECT hb.batch_id, hb.created_at, COALESCE(hb.surtidos_local,0) AS surtidos_local,
                hb.item_id AS hb_item_id,
                COALESCE(i.name, '')  AS item_name,
                COALESCE(i.code, '')  AS item_code,
                COALESCE(i.corte, '') AS item_corte,
                i.label AS item_label
         FROM history_batches hb
         LEFT JOIN items i ON i.id = hb.item_id
         WHERE hb.batch_id = ?`
      ).bind(batchId).first();
    }
    if (!head) return json5({ ok: false, error: "not found" }, 404);
    const lines = await DB.prepare(
      `SELECT side, color, size, qty
       FROM history_withdrawals
       WHERE batch_id = ?
       ORDER BY side, color, size`
    ).bind(batchId).all().then((r) => r.results || []);
    const localMap = {};
    const onlineMap = {};
    const colourSet = /* @__PURE__ */ new Set();
    const sizeSet = /* @__PURE__ */ new Set();
    let totalLocal = 0;
    let totalOnline = 0;
    for (const ln of lines) {
      const side = String(ln.side || "").toLowerCase();
      const colour = String(ln.color || "");
      const size = String(ln.size || "");
      const qty = clampInt2(ln.qty);
      if (!qty) continue;
      colourSet.add(colour);
      sizeSet.add(size);
      if (side === "local") {
        if (!localMap[colour]) localMap[colour] = {};
        localMap[colour][size] = (localMap[colour][size] || 0) + qty;
        totalLocal += qty;
      } else if (side === "online") {
        if (!onlineMap[colour]) onlineMap[colour] = {};
        onlineMap[colour][size] = (onlineMap[colour][size] || 0) + qty;
        totalOnline += qty;
      }
    }
    let canonicalColours = [];
    let canonicalSizes = [];
    const itemId = head.hb_item_id;
    if (itemId) {
      try {
        const itemRow = await DB.prepare("SELECT colours, sizes FROM items WHERE id = ?").bind(itemId).first();
        if (itemRow) {
          if (itemRow.colours) {
            try {
              const arr = JSON.parse(itemRow.colours);
              if (Array.isArray(arr)) canonicalColours = arr.map((c) => String(c || "").trim()).filter(Boolean);
            } catch {
            }
          }
          if (itemRow.sizes) {
            try {
              const arr = JSON.parse(itemRow.sizes);
              if (Array.isArray(arr)) canonicalSizes = arr.map((s) => String(s || "").trim()).filter(Boolean);
            } catch {
            }
          }
        }
      } catch {
      }
    }
    const orderedColours = [...canonicalColours];
    for (const c of colourSet) {
      if (!orderedColours.includes(c)) orderedColours.push(c);
    }
    const orderedSizes = [...canonicalSizes];
    for (const s of sizeSet) {
      if (!orderedSizes.includes(s)) orderedSizes.push(s);
    }
    return json5({
      ok: true,
      batch: {
        id: head.batch_id,
        created_at: head.created_at,
        surtidos_local: clampInt2(head.surtidos_local),
        item: {
          id: head.hb_item_id || null,
          name: head.item_name || "",
          code: head.item_code || "",
          corte: head.item_corte || "",
          label: normLabel(head.item_label)
        }
      },
      local: {
        quantities: localMap,
        total: totalLocal,
        ...clampInt2(head.surtidos_local) > 0 ? { surtidos: clampInt2(head.surtidos_local) } : {}
      },
      online: {
        quantities: onlineMap,
        total: totalOnline
      },
      totals: {
        local: totalLocal,
        online: totalOnline,
        grand: totalLocal + totalOnline
      },
      order: {
        colours: orderedColours,
        sizes: orderedSizes
      }
    });
  } catch (err) {
    return json5({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestGet4, "onRequestGet");
async function onRequestDelete({ params, env }) {
  try {
    const DB = dbFromEnv5(env);
    const batchId = String(params?.id || "").trim();
    if (!batchId) return json5({ ok: false, error: "invalid batchId" }, 400);
    await DB.prepare("DELETE FROM history_withdrawals WHERE batch_id=?").bind(batchId).run();
    await DB.prepare("DELETE FROM history_batches WHERE batch_id=?").bind(batchId).run();
    return json5({ ok: true });
  } catch (err) {
    return json5({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestDelete, "onRequestDelete");

// api/items/[id]/index.js
function json6(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json6, "json");
function dbFromEnv6(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found.");
  }
  return db;
}
__name(dbFromEnv6, "dbFromEnv");
function classifyLabel(raw) {
  const l = String(raw || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICI\xD3N") return "REPOSICION";
  return "NUEVO";
}
__name(classifyLabel, "classifyLabel");
function clampInt3(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}
__name(clampInt3, "clampInt");
async function onRequestGet5({ params, env }) {
  try {
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json6({ ok: false, error: "invalid id" }, 400);
    const DB = dbFromEnv6(env);
    let item;
    try {
      item = await DB.prepare(
        "SELECT id,name,code,corte,label,colours,sizes,surtidos_local FROM items WHERE id=?"
      ).bind(id).first();
    } catch {
      item = await DB.prepare(
        "SELECT id,name,code,corte,label,colours,sizes FROM items WHERE id=?"
      ).bind(id).first();
      item.surtidos_local = 0;
    }
    if (!item) return json6({ ok: false, error: "not found" }, 404);
    const rows = await DB.prepare(
      `SELECT colour AS color, size,
              COALESCE(local_qty,0)  AS local_qty,
              COALESCE(online_qty,0) AS online_qty
       FROM quantities WHERE item_id=? ORDER BY colour,size`
    ).bind(id).all().then((r) => r.results || []);
    const quantities = {};
    const sizeSet = /* @__PURE__ */ new Set();
    const colorSet = /* @__PURE__ */ new Set();
    for (const r of rows) {
      const c = String(r.color || "");
      const s = String(r.size || "");
      colorSet.add(c);
      sizeSet.add(s);
      if (!quantities[c]) quantities[c] = {};
      quantities[c][s] = { local: Number(r.local_qty || 0), online: Number(r.online_qty || 0) };
    }
    let storedColours = [];
    let storedSizes = [];
    try {
      if (item.colours) {
        const parsed = JSON.parse(item.colours);
        if (Array.isArray(parsed)) storedColours = parsed.map((s) => String(s || "").trim()).filter(Boolean);
      }
    } catch {
    }
    try {
      if (item.sizes) {
        const parsed = JSON.parse(item.sizes);
        if (Array.isArray(parsed)) storedSizes = parsed.map((s) => String(s || "").trim()).filter(Boolean);
      }
    } catch {
    }
    const coloursList = [...storedColours];
    for (const c of colorSet) {
      if (!coloursList.includes(c)) coloursList.push(c);
    }
    const sizesList = [...storedSizes];
    for (const s of sizeSet) {
      if (!sizesList.includes(s)) sizesList.push(s);
    }
    return json6({
      ok: true,
      item: {
        id: item.id,
        name: item.name,
        code: item.code,
        corte: item.corte,
        label: classifyLabel(item.label),
        sizes: sizesList,
        colours: coloursList,
        surtidos_local: Number(item.surtidos_local || 0)
      },
      quantities
    });
  } catch (err) {
    return json6({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestGet5, "onRequestGet");
async function onRequestPut({ request, params, env }) {
  try {
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json6({ ok: false, error: "invalid id" }, 400);
    const DB = dbFromEnv6(env);
    let body = {};
    try {
      body = await request.json();
    } catch {
    }
    const cur = await DB.prepare("SELECT name,code,corte,label,colours,sizes FROM items WHERE id=?").bind(id).first();
    if (!cur) return json6({ ok: false, error: "not found" }, 404);
    const next = {
      name: body.name ?? cur.name,
      code: body.code ?? cur.code,
      corte: body.corte ?? cur.corte,
      label: body.label != null ? classifyLabel(body.label) : cur.label,
      colours: cur.colours,
      sizes: cur.sizes
    };
    if (Array.isArray(body.colours)) {
      const arr = body.colours.map((c) => String(c || "").trim()).filter(Boolean);
      next.colours = JSON.stringify(arr);
    }
    if (Array.isArray(body.sizes)) {
      const arr = body.sizes.map((s) => String(s || "").trim()).filter(Boolean);
      next.sizes = JSON.stringify(arr);
    }
    await DB.prepare(
      "UPDATE items SET name=?,code=?,corte=?,label=?,colours=?,sizes=? WHERE id=?"
    ).bind(next.name, next.code, next.corte, next.label, next.colours, next.sizes, id).run();
    if (Object.prototype.hasOwnProperty.call(body, "surtidos_local")) {
      const v = clampInt3(body.surtidos_local);
      try {
        await DB.prepare("UPDATE items SET surtidos_local=? WHERE id=?").bind(v, id).run();
      } catch {
      }
    }
    const target = {};
    if (body.quantities && typeof body.quantities === "object") {
      for (const colour of Object.keys(body.quantities)) {
        const sz = body.quantities[colour] || {};
        for (const size of Object.keys(sz)) {
          const o = sz[size] || {};
          if (!target[colour]) target[colour] = {};
          target[colour][size] = {
            local: o.local != null ? clampInt3(o.local) : void 0,
            online: o.online != null ? clampInt3(o.online) : void 0
          };
        }
      }
    }
    if (body.local && typeof body.local === "object") {
      for (const colour of Object.keys(body.local)) {
        const sz = body.local[colour] || {};
        for (const size of Object.keys(sz)) {
          const v = clampInt3(sz[size]);
          if (!target[colour]) target[colour] = {};
          target[colour][size] = target[colour][size] || {};
          target[colour][size].local = v;
        }
      }
    }
    if (body.online && typeof body.online === "object") {
      for (const colour of Object.keys(body.online)) {
        const sz = body.online[colour] || {};
        for (const size of Object.keys(sz)) {
          const v = clampInt3(sz[size]);
          if (!target[colour]) target[colour] = {};
          target[colour][size] = target[colour][size] || {};
          target[colour][size].online = v;
        }
      }
    }
    const anyQty = Object.keys(target).length && Object.values(target).some((v) => Object.keys(v).length);
    if (!anyQty) return json6({ ok: true });
    for (const colour of Object.keys(target)) {
      const szMap = target[colour] || {};
      for (const size of Object.keys(szMap)) {
        const part = szMap[size] || {};
        const exists = await DB.prepare(
          "SELECT local_qty,online_qty FROM quantities WHERE item_id=? AND colour=? AND size=?"
        ).bind(id, colour, size).first();
        if (exists) {
          const newLocal = part.local != null ? part.local : Number(exists.local_qty || 0);
          const newOnline = part.online != null ? part.online : Number(exists.online_qty || 0);
          await DB.prepare(
            "UPDATE quantities SET local_qty=?, online_qty=? WHERE item_id=? AND colour=? AND size=?"
          ).bind(newLocal, newOnline, id, colour, size).run();
        } else {
          const insLocal = part.local != null ? part.local : 0;
          const insOnline = part.online != null ? part.online : 0;
          await DB.prepare(
            "INSERT INTO quantities (item_id, colour, size, local_qty, online_qty) VALUES (?, ?, ?, ?, ?)"
          ).bind(id, colour, size, insLocal, insOnline).run();
        }
      }
    }
    return json6({ ok: true });
  } catch (err) {
    return json6({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestPut, "onRequestPut");
async function onRequestDelete2({ params, env }) {
  try {
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json6({ ok: false, error: "invalid id" }, 400);
    const DB = dbFromEnv6(env);
    let canDetach = false;
    try {
      await DB.prepare("SELECT item_name FROM history_batches LIMIT 1").first();
      canDetach = true;
    } catch {
    }
    if (canDetach) {
      try {
        const cur = await DB.prepare(
          "SELECT name, code, corte, label FROM items WHERE id=?"
        ).bind(id).first();
        if (cur) {
          await DB.prepare(
            `UPDATE history_batches
               SET item_name  = COALESCE(NULLIF(item_name,  ''), ?),
                   item_code  = COALESCE(NULLIF(item_code,  ''), ?),
                   item_corte = COALESCE(NULLIF(item_corte, ''), ?),
                   item_label = COALESCE(NULLIF(item_label, ''), ?)
             WHERE item_id = ?`
          ).bind(cur.name || "", cur.code || "", cur.corte || "", String(cur.label || ""), id).run();
        }
      } catch {
      }
      try {
        await DB.prepare("UPDATE history_batches SET item_id = NULL WHERE item_id = ?").bind(id).run();
      } catch {
      }
    }
    const ts = Date.now().toString(36);
    const dummy = `__deleted_${id}_${ts}`;
    try {
      await DB.prepare("UPDATE quantities SET local_qty=0, online_qty=0 WHERE item_id=?").bind(id).run();
    } catch {
    }
    try {
      await DB.prepare(
        "UPDATE items SET name=?, code=?, corte=?, label=?, surtidos_local=0 WHERE id=?"
      ).bind(dummy, dummy, "", "DELETED", id).run();
    } catch (err) {
      try {
        await DB.prepare("DELETE FROM quantities WHERE item_id=?").bind(id).run();
      } catch {
      }
      try {
        await DB.prepare("DELETE FROM items WHERE id=?").bind(id).run();
      } catch {
      }
    }
    return json6({ ok: true });
  } catch (err) {
    return json6({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestDelete2, "onRequestDelete");

// api/weekly/[id].js
var json7 = /* @__PURE__ */ __name((obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json; charset=utf-8" }
}), "json");
function dbFromEnv7(env) {
  const db = env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found. Expected INVENTARIO_DB or inventario_paez.");
  }
  return db;
}
__name(dbFromEnv7, "dbFromEnv");
var normKey = /* @__PURE__ */ __name((a, c, n) => `${String(a || "").trim()}|||${String(c || "").trim()}|||${String(n || "").trim().toUpperCase()}`, "normKey");
async function onRequestPut2({ env, params, request }) {
  const db = dbFromEnv7(env);
  const batchId = params.id;
  let body;
  try {
    body = await request.json();
  } catch {
    return json7({ error: "JSON inv\xE1lido" }, 400);
  }
  const rows = Array.isArray(body?.rows) ? body.rows : [];
  const range = typeof body?.range === "string" ? body.range : void 0;
  if (!rows.length) return json7({ error: "No hay filas para actualizar" }, 400);
  const seen = /* @__PURE__ */ new Set();
  const dups = [];
  for (const r of rows) {
    const key = normKey(r.articulo, r.corte, r.nombre);
    if (seen.has(key)) dups.push({ articulo: r.articulo, corte: r.corte || "", nombre: r.nombre });
    else seen.add(key);
  }
  if (dups.length) return json7({ error: "Duplicados detectados", duplicates: dups }, 400);
  const stmts = [];
  if (typeof range === "string") {
    stmts.push(db.prepare(`UPDATE weekly_batches SET range_title = ? WHERE id = ?`).bind(range, batchId));
  }
  stmts.push(db.prepare(`DELETE FROM weekly_rows WHERE batch_id = ?`).bind(batchId));
  for (const r of rows) {
    stmts.push(
      db.prepare(
        `INSERT INTO weekly_rows
         (batch_id, dia, articulo, corte, nombre, clase, piso, local, online, repo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        batchId,
        String(r.dia || ""),
        String(r.articulo || ""),
        String(r.corte || ""),
        String(r.nombre || ""),
        String(r.clase || ""),
        String(r.piso || ""),
        String(r.local || ""),
        String(r.online || ""),
        r.repo ? 1 : 0
      )
    );
  }
  try {
    await db.batch(stmts);
    return json7({ ok: true });
  } catch (e) {
    return json7({ error: String(e?.message || e) }, 500);
  }
}
__name(onRequestPut2, "onRequestPut");
async function onRequestDelete3({ env, params }) {
  const db = dbFromEnv7(env);
  const batchId = params.id;
  try {
    await db.prepare(`DELETE FROM weekly_batches WHERE id = ?`).bind(batchId).run();
    return json7({ ok: true });
  } catch (e) {
    return json7({ error: String(e?.message || e) }, 500);
  }
}
__name(onRequestDelete3, "onRequestDelete");

// api/history/index.js
function json8(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json8, "json");
function dbFromEnv8(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found.");
  }
  return db;
}
__name(dbFromEnv8, "dbFromEnv");
function parseIntSafe(v, def) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
}
__name(parseIntSafe, "parseIntSafe");
function parseQuery(url) {
  const u = new URL(url);
  const q = (u.searchParams.get("q") || "").trim();
  const itemId = u.searchParams.get("itemId");
  const side = (u.searchParams.get("side") || "").toLowerCase();
  const from = (u.searchParams.get("from") || "").trim();
  const to = (u.searchParams.get("to") || "").trim();
  const page = parseIntSafe(u.searchParams.get("page"), 1);
  const limit = parseIntSafe(u.searchParams.get("limit"), 20);
  return { q, itemId: itemId ? Number(itemId) : null, side, from, to, page, limit };
}
__name(parseQuery, "parseQuery");
function buildFilters({ q, itemId, side, from, to }) {
  const where = [];
  const binds = [];
  if (q) {
    const like = `%${q.toLowerCase()}%`;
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
__name(buildFilters, "buildFilters");
async function onRequestGet6({ request, env }) {
  try {
    const DB = dbFromEnv8(env);
    const { q, itemId, side, from, to, page, limit } = parseQuery(request.url);
    const { whereSql, binds } = buildFilters({ q, itemId, side, from, to });
    const offset = (page - 1) * limit;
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
    const items = rows.map((r) => ({
      batch_id: r.batch_id,
      created_at: r.created_at,
      surtidos_local: Number(r.surtidos_local || 0),
      item: {
        id: r.hb_item_id ?? r.item_id ?? null,
        name: r.item_name || "",
        code: r.item_code || "",
        corte: r.item_corte || ""
      },
      local_qty: Number(r.local_qty || 0),
      online_qty: Number(r.online_qty || 0),
      total_qty: Number(r.total_qty || 0)
    }));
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
    return json8({
      items,
      page,
      limit,
      total: Number(tot || 0),
      summary: {
        totalBatches: Number(srow?.totalBatches || 0),
        sumLocal: Number(srow?.sumLocal || 0),
        sumOnline: Number(srow?.sumOnline || 0),
        sumTotal: Number(srow?.sumTotal || 0)
      },
      filters: { q, itemId, side, from, to }
    });
  } catch (err) {
    return json8({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestGet6, "onRequestGet");

// api/items/index.js
function json9(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json9, "json");
function dbFromEnv9(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error(
      'D1 binding not found. Configur\xE1 [[d1_databases]] con binding = "DB" (o INVENTARIO_DB / inventario_paez) en wrangler.toml'
    );
  }
  return db;
}
__name(dbFromEnv9, "dbFromEnv");
function normLabel2(raw) {
  const l = String(raw || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICI\xD3N") return "REPOSICION";
  return "NUEVO";
}
__name(normLabel2, "normLabel");
function parseIntSafe2(v, def) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
}
__name(parseIntSafe2, "parseIntSafe");
function parseQuery2(url) {
  const u = new URL(url);
  const q = u.searchParams.get("q") || "";
  const labelRaw = u.searchParams.get("label");
  const label = labelRaw ? normLabel2(labelRaw) : null;
  const page = parseIntSafe2(u.searchParams.get("page"), 1);
  const limit = parseIntSafe2(u.searchParams.get("limit"), 50);
  const sort = (u.searchParams.get("sort") || "name").toLowerCase();
  const dir = (u.searchParams.get("dir") || "asc").toLowerCase();
  return { q, label, page, limit, sort, dir };
}
__name(parseQuery2, "parseQuery");
function buildFilters2({ q, label }) {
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
  where.push("UPPER(TRIM(i.label)) != 'DELETED'");
  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  return { whereSql, binds };
}
__name(buildFilters2, "buildFilters");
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
__name(buildOrder, "buildOrder");
async function onRequestGet7({ request, env }) {
  try {
    const DB = dbFromEnv9(env);
    const { q, label, page, limit, sort, dir } = parseQuery2(request.url);
    const { whereSql, binds } = buildFilters2({ q, label });
    const orderSql = buildOrder(sort, dir);
    const offset = (page - 1) * limit;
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
      label: normLabel2(r.label),
      local_total: Number(r.local_total || 0),
      online_total: Number(r.online_total || 0)
    }));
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
    return json9({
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
          STOCK: Number(lbls?.stock || 0)
        }
      },
      filters: { q, label, sort, dir }
    });
  } catch (err) {
    return json9({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestGet7, "onRequestGet");
async function onRequestPost3({ request, env }) {
  try {
    const DB = dbFromEnv9(env);
    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const name = String(body.name || "").trim();
    const code = String(body.code || "").trim();
    const corte = String(body.corte || "").trim();
    const label = normLabel2(body.label);
    const merge = Boolean(body.merge);
    let coloursArr = [];
    let sizesArr = [];
    if (Array.isArray(body.colours)) {
      coloursArr = body.colours.map((c) => String(c || "").trim()).filter(Boolean);
    }
    if (Array.isArray(body.sizes)) {
      sizesArr = body.sizes.map((s) => String(s || "").trim()).filter(Boolean);
    }
    const coloursJson = JSON.stringify(coloursArr);
    const sizesJson = JSON.stringify(sizesArr);
    let surtidosVal = 0;
    if (body.surtidos !== void 0) {
      const n = Number(body.surtidos);
      surtidosVal = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }
    if (!name) return json9({ ok: false, error: "name required" }, 400);
    const dupNameRow = await DB.prepare(
      "SELECT id FROM items WHERE UPPER(name) = UPPER(?)"
    ).bind(name).first();
    const dupCodeRow = await DB.prepare(
      "SELECT id FROM items WHERE UPPER(code) = UPPER(?) AND UPPER(IFNULL(corte,'')) = UPPER(IFNULL(?, ''))"
    ).bind(code, corte).first();
    let itemId;
    if ((dupNameRow || dupCodeRow) && !merge) {
      const existing = dupNameRow?.id || dupCodeRow?.id;
      return json9({ ok: false, error: "duplicate", existingId: existing }, 409);
    }
    const dupRow = dupNameRow || dupCodeRow;
    if (dupRow && merge) {
      itemId = dupRow.id;
      const updates = [];
      const binds = [];
      if (body.label) {
        updates.push("label = ?");
        binds.push(label);
      }
      if (coloursArr.length) {
        updates.push("colours = ?");
        binds.push(coloursJson);
      }
      if (sizesArr.length) {
        updates.push("sizes = ?");
        binds.push(sizesJson);
      }
      if (body.surtidos !== void 0) {
        updates.push("surtidos_local = ?");
        binds.push(surtidosVal);
      }
      if (updates.length) {
        await DB.prepare(`UPDATE items SET ${updates.join(", ")} WHERE id = ?`).bind(...binds, itemId).run();
      }
    } else {
      const ins = await DB.prepare(
        "INSERT INTO items (name, code, corte, label, colours, sizes, surtidos_local) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(name, code, corte, label, coloursJson, sizesJson, surtidosVal).run();
      itemId = ins?.meta?.last_row_id;
    }
    const isDup = Boolean(dupRow) && merge;
    if (itemId && body.quantities && typeof body.quantities === "object") {
      for (const colour of Object.keys(body.quantities)) {
        const sizesMap = body.quantities[colour] || {};
        for (const size of Object.keys(sizesMap)) {
          const o = sizesMap[size] || {};
          const local = Number(o.local ?? 0);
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
    return json9({ ok: true, id: itemId }, isDup ? 200 : 201);
  } catch (err) {
    return json9({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestPost3, "onRequestPost");

// api/weekly/index.js
var json10 = /* @__PURE__ */ __name((obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json; charset=utf-8" }
}), "json");
function dbFromEnv10(env) {
  const db = env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found. Expected INVENTARIO_DB or inventario_paez.");
  }
  return db;
}
__name(dbFromEnv10, "dbFromEnv");
var normKey2 = /* @__PURE__ */ __name((a, c, n) => `${String(a || "").trim()}|||${String(c || "").trim()}|||${String(n || "").trim().toUpperCase()}`, "normKey");
async function onRequestGet8({ env }) {
  const db = dbFromEnv10(env);
  const batch = await db.prepare(
    `SELECT id, range_title, created_at
       FROM weekly_batches
   ORDER BY datetime(created_at) DESC
      LIMIT 1`
  ).first();
  if (!batch) return json10({ ok: true, batch: null, rows: [] });
  const rows = (await db.prepare(
    `SELECT id, dia, articulo, corte, nombre, clase, piso, local, online, repo
       FROM weekly_rows
      WHERE batch_id = ?
   ORDER BY id`
  ).bind(batch.id).all()).results || [];
  return json10({ ok: true, batch, rows });
}
__name(onRequestGet8, "onRequestGet");
async function onRequestPost4({ env, request }) {
  const db = dbFromEnv10(env);
  let body;
  try {
    body = await request.json();
  } catch {
    return json10({ error: "JSON inv\xE1lido" }, 400);
  }
  const range = String(body?.range || "").trim();
  const rows = Array.isArray(body?.rows) ? body.rows : [];
  if (!rows.length) return json10({ error: "No hay filas para guardar" }, 400);
  const seen = /* @__PURE__ */ new Set();
  const dups = [];
  for (const r of rows) {
    const key = normKey2(r.articulo, r.corte, r.nombre);
    if (seen.has(key)) dups.push({ articulo: r.articulo, corte: r.corte || "", nombre: r.nombre });
    else seen.add(key);
  }
  if (dups.length) return json10({ error: "Duplicados detectados", duplicates: dups }, 400);
  let batchId;
  try {
    if (globalThis.crypto?.randomUUID) batchId = globalThis.crypto.randomUUID();
  } catch {
  }
  if (!batchId) batchId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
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
        String(r.dia || ""),
        String(r.articulo || ""),
        String(r.corte || ""),
        String(r.nombre || ""),
        String(r.clase || ""),
        String(r.piso || ""),
        String(r.local || ""),
        String(r.online || ""),
        r.repo ? 1 : 0
      )
    );
  }
  try {
    await db.batch(stmts);
    return json10({ ok: true, batchId });
  } catch (e) {
    return json10({ error: String(e?.message || e) }, 500);
  }
}
__name(onRequestPost4, "onRequestPost");

// ../.wrangler/tmp/pages-qltLUZ/functionsRoutes-0.21282398933708713.mjs
var routes = [
  {
    routePath: "/api/items/:id/withdraw",
    mountPath: "/api/items/:id/withdraw",
    method: "POST",
    middlewares: [],
    modules: [onRequestPost]
  },
  {
    routePath: "/api/export/sheets",
    mountPath: "/api/export",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet]
  },
  {
    routePath: "/api/export/sheets",
    mountPath: "/api/export",
    method: "POST",
    middlewares: [],
    modules: [onRequestPost2]
  },
  {
    routePath: "/api/history/summary",
    mountPath: "/api/history",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet2]
  },
  {
    routePath: "/api/items/lookup",
    mountPath: "/api/items",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet3]
  },
  {
    routePath: "/api/history/:id",
    mountPath: "/api/history",
    method: "DELETE",
    middlewares: [],
    modules: [onRequestDelete]
  },
  {
    routePath: "/api/history/:id",
    mountPath: "/api/history",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet4]
  },
  {
    routePath: "/api/items/:id",
    mountPath: "/api/items/:id",
    method: "DELETE",
    middlewares: [],
    modules: [onRequestDelete2]
  },
  {
    routePath: "/api/items/:id",
    mountPath: "/api/items/:id",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet5]
  },
  {
    routePath: "/api/items/:id",
    mountPath: "/api/items/:id",
    method: "PUT",
    middlewares: [],
    modules: [onRequestPut]
  },
  {
    routePath: "/api/weekly/:id",
    mountPath: "/api/weekly",
    method: "DELETE",
    middlewares: [],
    modules: [onRequestDelete3]
  },
  {
    routePath: "/api/weekly/:id",
    mountPath: "/api/weekly",
    method: "PUT",
    middlewares: [],
    modules: [onRequestPut2]
  },
  {
    routePath: "/api/history",
    mountPath: "/api/history",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet6]
  },
  {
    routePath: "/api/items",
    mountPath: "/api/items",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet7]
  },
  {
    routePath: "/api/items",
    mountPath: "/api/items",
    method: "POST",
    middlewares: [],
    modules: [onRequestPost3]
  },
  {
    routePath: "/api/weekly",
    mountPath: "/api/weekly",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet8]
  },
  {
    routePath: "/api/weekly",
    mountPath: "/api/weekly",
    method: "POST",
    middlewares: [],
    modules: [onRequestPost4]
  }
];

// ../../../../AppData/Roaming/npm/node_modules/wrangler/node_modules/path-to-regexp/dist.es2015/index.js
function lexer(str) {
  var tokens = [];
  var i = 0;
  while (i < str.length) {
    var char = str[i];
    if (char === "*" || char === "+" || char === "?") {
      tokens.push({ type: "MODIFIER", index: i, value: str[i++] });
      continue;
    }
    if (char === "\\") {
      tokens.push({ type: "ESCAPED_CHAR", index: i++, value: str[i++] });
      continue;
    }
    if (char === "{") {
      tokens.push({ type: "OPEN", index: i, value: str[i++] });
      continue;
    }
    if (char === "}") {
      tokens.push({ type: "CLOSE", index: i, value: str[i++] });
      continue;
    }
    if (char === ":") {
      var name = "";
      var j = i + 1;
      while (j < str.length) {
        var code = str.charCodeAt(j);
        if (
          // `0-9`
          code >= 48 && code <= 57 || // `A-Z`
          code >= 65 && code <= 90 || // `a-z`
          code >= 97 && code <= 122 || // `_`
          code === 95
        ) {
          name += str[j++];
          continue;
        }
        break;
      }
      if (!name)
        throw new TypeError("Missing parameter name at ".concat(i));
      tokens.push({ type: "NAME", index: i, value: name });
      i = j;
      continue;
    }
    if (char === "(") {
      var count = 1;
      var pattern = "";
      var j = i + 1;
      if (str[j] === "?") {
        throw new TypeError('Pattern cannot start with "?" at '.concat(j));
      }
      while (j < str.length) {
        if (str[j] === "\\") {
          pattern += str[j++] + str[j++];
          continue;
        }
        if (str[j] === ")") {
          count--;
          if (count === 0) {
            j++;
            break;
          }
        } else if (str[j] === "(") {
          count++;
          if (str[j + 1] !== "?") {
            throw new TypeError("Capturing groups are not allowed at ".concat(j));
          }
        }
        pattern += str[j++];
      }
      if (count)
        throw new TypeError("Unbalanced pattern at ".concat(i));
      if (!pattern)
        throw new TypeError("Missing pattern at ".concat(i));
      tokens.push({ type: "PATTERN", index: i, value: pattern });
      i = j;
      continue;
    }
    tokens.push({ type: "CHAR", index: i, value: str[i++] });
  }
  tokens.push({ type: "END", index: i, value: "" });
  return tokens;
}
__name(lexer, "lexer");
function parse(str, options) {
  if (options === void 0) {
    options = {};
  }
  var tokens = lexer(str);
  var _a = options.prefixes, prefixes = _a === void 0 ? "./" : _a, _b = options.delimiter, delimiter = _b === void 0 ? "/#?" : _b;
  var result = [];
  var key = 0;
  var i = 0;
  var path = "";
  var tryConsume = /* @__PURE__ */ __name(function(type) {
    if (i < tokens.length && tokens[i].type === type)
      return tokens[i++].value;
  }, "tryConsume");
  var mustConsume = /* @__PURE__ */ __name(function(type) {
    var value2 = tryConsume(type);
    if (value2 !== void 0)
      return value2;
    var _a2 = tokens[i], nextType = _a2.type, index = _a2.index;
    throw new TypeError("Unexpected ".concat(nextType, " at ").concat(index, ", expected ").concat(type));
  }, "mustConsume");
  var consumeText = /* @__PURE__ */ __name(function() {
    var result2 = "";
    var value2;
    while (value2 = tryConsume("CHAR") || tryConsume("ESCAPED_CHAR")) {
      result2 += value2;
    }
    return result2;
  }, "consumeText");
  var isSafe = /* @__PURE__ */ __name(function(value2) {
    for (var _i = 0, delimiter_1 = delimiter; _i < delimiter_1.length; _i++) {
      var char2 = delimiter_1[_i];
      if (value2.indexOf(char2) > -1)
        return true;
    }
    return false;
  }, "isSafe");
  var safePattern = /* @__PURE__ */ __name(function(prefix2) {
    var prev = result[result.length - 1];
    var prevText = prefix2 || (prev && typeof prev === "string" ? prev : "");
    if (prev && !prevText) {
      throw new TypeError('Must have text between two parameters, missing text after "'.concat(prev.name, '"'));
    }
    if (!prevText || isSafe(prevText))
      return "[^".concat(escapeString(delimiter), "]+?");
    return "(?:(?!".concat(escapeString(prevText), ")[^").concat(escapeString(delimiter), "])+?");
  }, "safePattern");
  while (i < tokens.length) {
    var char = tryConsume("CHAR");
    var name = tryConsume("NAME");
    var pattern = tryConsume("PATTERN");
    if (name || pattern) {
      var prefix = char || "";
      if (prefixes.indexOf(prefix) === -1) {
        path += prefix;
        prefix = "";
      }
      if (path) {
        result.push(path);
        path = "";
      }
      result.push({
        name: name || key++,
        prefix,
        suffix: "",
        pattern: pattern || safePattern(prefix),
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    var value = char || tryConsume("ESCAPED_CHAR");
    if (value) {
      path += value;
      continue;
    }
    if (path) {
      result.push(path);
      path = "";
    }
    var open = tryConsume("OPEN");
    if (open) {
      var prefix = consumeText();
      var name_1 = tryConsume("NAME") || "";
      var pattern_1 = tryConsume("PATTERN") || "";
      var suffix = consumeText();
      mustConsume("CLOSE");
      result.push({
        name: name_1 || (pattern_1 ? key++ : ""),
        pattern: name_1 && !pattern_1 ? safePattern(prefix) : pattern_1,
        prefix,
        suffix,
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    mustConsume("END");
  }
  return result;
}
__name(parse, "parse");
function match(str, options) {
  var keys = [];
  var re = pathToRegexp(str, keys, options);
  return regexpToFunction(re, keys, options);
}
__name(match, "match");
function regexpToFunction(re, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.decode, decode = _a === void 0 ? function(x) {
    return x;
  } : _a;
  return function(pathname) {
    var m = re.exec(pathname);
    if (!m)
      return false;
    var path = m[0], index = m.index;
    var params = /* @__PURE__ */ Object.create(null);
    var _loop_1 = /* @__PURE__ */ __name(function(i2) {
      if (m[i2] === void 0)
        return "continue";
      var key = keys[i2 - 1];
      if (key.modifier === "*" || key.modifier === "+") {
        params[key.name] = m[i2].split(key.prefix + key.suffix).map(function(value) {
          return decode(value, key);
        });
      } else {
        params[key.name] = decode(m[i2], key);
      }
    }, "_loop_1");
    for (var i = 1; i < m.length; i++) {
      _loop_1(i);
    }
    return { path, index, params };
  };
}
__name(regexpToFunction, "regexpToFunction");
function escapeString(str) {
  return str.replace(/([.+*?=^!:${}()[\]|/\\])/g, "\\$1");
}
__name(escapeString, "escapeString");
function flags(options) {
  return options && options.sensitive ? "" : "i";
}
__name(flags, "flags");
function regexpToRegexp(path, keys) {
  if (!keys)
    return path;
  var groupsRegex = /\((?:\?<(.*?)>)?(?!\?)/g;
  var index = 0;
  var execResult = groupsRegex.exec(path.source);
  while (execResult) {
    keys.push({
      // Use parenthesized substring match if available, index otherwise
      name: execResult[1] || index++,
      prefix: "",
      suffix: "",
      modifier: "",
      pattern: ""
    });
    execResult = groupsRegex.exec(path.source);
  }
  return path;
}
__name(regexpToRegexp, "regexpToRegexp");
function arrayToRegexp(paths, keys, options) {
  var parts = paths.map(function(path) {
    return pathToRegexp(path, keys, options).source;
  });
  return new RegExp("(?:".concat(parts.join("|"), ")"), flags(options));
}
__name(arrayToRegexp, "arrayToRegexp");
function stringToRegexp(path, keys, options) {
  return tokensToRegexp(parse(path, options), keys, options);
}
__name(stringToRegexp, "stringToRegexp");
function tokensToRegexp(tokens, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.strict, strict = _a === void 0 ? false : _a, _b = options.start, start = _b === void 0 ? true : _b, _c = options.end, end = _c === void 0 ? true : _c, _d = options.encode, encode = _d === void 0 ? function(x) {
    return x;
  } : _d, _e = options.delimiter, delimiter = _e === void 0 ? "/#?" : _e, _f = options.endsWith, endsWith = _f === void 0 ? "" : _f;
  var endsWithRe = "[".concat(escapeString(endsWith), "]|$");
  var delimiterRe = "[".concat(escapeString(delimiter), "]");
  var route = start ? "^" : "";
  for (var _i = 0, tokens_1 = tokens; _i < tokens_1.length; _i++) {
    var token = tokens_1[_i];
    if (typeof token === "string") {
      route += escapeString(encode(token));
    } else {
      var prefix = escapeString(encode(token.prefix));
      var suffix = escapeString(encode(token.suffix));
      if (token.pattern) {
        if (keys)
          keys.push(token);
        if (prefix || suffix) {
          if (token.modifier === "+" || token.modifier === "*") {
            var mod = token.modifier === "*" ? "?" : "";
            route += "(?:".concat(prefix, "((?:").concat(token.pattern, ")(?:").concat(suffix).concat(prefix, "(?:").concat(token.pattern, "))*)").concat(suffix, ")").concat(mod);
          } else {
            route += "(?:".concat(prefix, "(").concat(token.pattern, ")").concat(suffix, ")").concat(token.modifier);
          }
        } else {
          if (token.modifier === "+" || token.modifier === "*") {
            throw new TypeError('Can not repeat "'.concat(token.name, '" without a prefix and suffix'));
          }
          route += "(".concat(token.pattern, ")").concat(token.modifier);
        }
      } else {
        route += "(?:".concat(prefix).concat(suffix, ")").concat(token.modifier);
      }
    }
  }
  if (end) {
    if (!strict)
      route += "".concat(delimiterRe, "?");
    route += !options.endsWith ? "$" : "(?=".concat(endsWithRe, ")");
  } else {
    var endToken = tokens[tokens.length - 1];
    var isEndDelimited = typeof endToken === "string" ? delimiterRe.indexOf(endToken[endToken.length - 1]) > -1 : endToken === void 0;
    if (!strict) {
      route += "(?:".concat(delimiterRe, "(?=").concat(endsWithRe, "))?");
    }
    if (!isEndDelimited) {
      route += "(?=".concat(delimiterRe, "|").concat(endsWithRe, ")");
    }
  }
  return new RegExp(route, flags(options));
}
__name(tokensToRegexp, "tokensToRegexp");
function pathToRegexp(path, keys, options) {
  if (path instanceof RegExp)
    return regexpToRegexp(path, keys);
  if (Array.isArray(path))
    return arrayToRegexp(path, keys, options);
  return stringToRegexp(path, keys, options);
}
__name(pathToRegexp, "pathToRegexp");

// ../../../../AppData/Roaming/npm/node_modules/wrangler/templates/pages-template-worker.ts
var escapeRegex = /[.+?^${}()|[\]\\]/g;
function* executeRequest(request) {
  const requestPath = new URL(request.url).pathname;
  for (const route of [...routes].reverse()) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath);
    const mountMatchResult = mountMatcher(requestPath);
    if (matchResult && mountMatchResult) {
      for (const handler of route.middlewares.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path: mountMatchResult.path
        };
      }
    }
  }
  for (const route of routes) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: true
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath);
    const mountMatchResult = mountMatcher(requestPath);
    if (matchResult && mountMatchResult && route.modules.length) {
      for (const handler of route.modules.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path: matchResult.path
        };
      }
      break;
    }
  }
}
__name(executeRequest, "executeRequest");
var pages_template_worker_default = {
  async fetch(originalRequest, env, workerContext) {
    let request = originalRequest;
    const handlerIterator = executeRequest(request);
    let data = {};
    let isFailOpen = false;
    const next = /* @__PURE__ */ __name(async (input, init) => {
      if (input !== void 0) {
        let url = input;
        if (typeof input === "string") {
          url = new URL(input, request.url).toString();
        }
        request = new Request(url, init);
      }
      const result = handlerIterator.next();
      if (result.done === false) {
        const { handler, params, path } = result.value;
        const context = {
          request: new Request(request.clone()),
          functionPath: path,
          next,
          params,
          get data() {
            return data;
          },
          set data(value) {
            if (typeof value !== "object" || value === null) {
              throw new Error("context.data must be an object");
            }
            data = value;
          },
          env,
          waitUntil: workerContext.waitUntil.bind(workerContext),
          passThroughOnException: /* @__PURE__ */ __name(() => {
            isFailOpen = true;
          }, "passThroughOnException")
        };
        const response = await handler(context);
        if (!(response instanceof Response)) {
          throw new Error("Your Pages function should return a Response");
        }
        return cloneResponse(response);
      } else if ("ASSETS") {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      } else {
        const response = await fetch(request);
        return cloneResponse(response);
      }
    }, "next");
    try {
      return await next();
    } catch (error) {
      if (isFailOpen) {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      }
      throw error;
    }
  }
};
var cloneResponse = /* @__PURE__ */ __name((response) => (
  // https://fetch.spec.whatwg.org/#null-body-status
  new Response(
    [101, 204, 205, 304].includes(response.status) ? null : response.body,
    response
  )
), "cloneResponse");
export {
  pages_template_worker_default as default
};
