// functions/api/items/[id]/withdraw/index.js
// POST /api/items/:id/withdraw: registra un retiro (local u online), descuenta stock, maneja surtidos y escribe historial.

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

function uuid() {
  return (typeof crypto?.randomUUID === "function")
    ? crypto.randomUUID()
    : (Date.now().toString(36) + Math.random().toString(36).slice(2,10)).toUpperCase();
}
function clampInt(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}

function normalizeMapFromBody(body) {
  const out = {};
  if (body && typeof body === "object") {
    if (body.withdrawals && typeof body.withdrawals === "object") {
      for (const colour of Object.keys(body.withdrawals)) {
        const sizes = body.withdrawals[colour] || {};
        for (const size of Object.keys(sizes)) {
          const q = clampInt(sizes[size]); if (!q) continue;
          if (!out[colour]) out[colour] = {};
          out[colour][size] = (out[colour][size] || 0) + q;
        }
      }
    }
    if (Array.isArray(body.lines)) {
      for (const ln of body.lines) {
        const colour = String(ln?.color || "");
        const size   = String(ln?.size  || "");
        const q = clampInt(ln?.qty);
        if (!colour || !size || !q) continue;
        if (!out[colour]) out[colour] = {};
        out[colour][size] = (out[colour][size] || 0) + q;
      }
    }
  }
  return out;
}

async function getQuantitiesMap(DB, itemId) {
  const rows = await DB.prepare(
    `SELECT colour AS colour, size,
            COALESCE(local_qty,0)  AS local_qty,
            COALESCE(online_qty,0) AS online_qty
     FROM quantities WHERE item_id=? ORDER BY colour,size`
  ).bind(itemId).all().then(r=>r.results||[]);
  const map = {};
  for (const r of rows) {
    const c = String(r.colour || ""); const s = String(r.size || "");
    if (!map[c]) map[c] = {};
    map[c][s] = { local: Number(r.local_qty||0), online: Number(r.online_qty||0) };
  }
  return map;
}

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

function flattenMap(map) {
  const arr = [];
  for (const c of Object.keys(map)) {
    for (const s of Object.keys(map[c])) {
      const qty = clampInt(map[c][s]);
      if (qty) arr.push({ color:c, size:s, qty });
    }
  }
  return arr;
}

export async function onRequestPost({ request, params, env }) {
  try {
    const DB = dbFromEnv(env);
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json({ ok:false, error:"invalid id" }, 400);

    const body = await request.json().catch(() => ({}));
    const side = String(body?.side || "").toLowerCase();
    const retirarTodo = Boolean(body?.retirarTodo || body?.all);
    if (side !== "local" && side !== "online") return json({ ok:false, error:"invalid side" }, 400);

    let item;
    try {
      item = await DB.prepare(
        "SELECT id, name, code, corte, label, COALESCE(surtidos_local,0) AS surtidos_local FROM items WHERE id = ?"
      ).bind(id).first();
    } catch {
      item = await DB.prepare("SELECT id, name, code, corte, label FROM items WHERE id = ?").bind(id).first();
      item.surtidos_local = 0;
    }
    if (!item) return json({ ok:false, error:"item not found" }, 404);

    const stockMap = await getQuantitiesMap(DB, id);
    const reqMap = retirarTodo ? computeAllWithdrawals(stockMap, side) : normalizeMapFromBody(body);

    const hasAny = Object.keys(reqMap).length && Object.values(reqMap).some(m => Object.keys(m).length);
    if (!retirarTodo && !hasAny) return json({ ok:false, error:"no withdrawals provided" }, 400);

    let surtidosToWithdraw = 0;
    if (side === 'local') {
      if (retirarTodo) {
        surtidosToWithdraw = clampInt(item.surtidos_local||0);
      } else if (body?.surtidos !== undefined) {
        surtidosToWithdraw = clampInt(body.surtidos);
        if (surtidosToWithdraw > clampInt(item.surtidos_local||0)) {
          return json({ ok:false, error:"surtidos insufficient" }, 400);
        }
      }
    }

    // Validate stock
    for (const c of Object.keys(reqMap)) {
      for (const s of Object.keys(reqMap[c]||{})) {
        const want = clampInt(reqMap[c][s]);
        if (!want) continue;
        const have = clampInt(stockMap?.[c]?.[s]?.[side] || 0);
        if (want > have) {
          return json({ ok:false, error:`Stock insuficiente para ${c} ${s} (${side})` }, 400);
        }
      }
    }

    // Descontar cantidades
    for (const c of Object.keys(reqMap)) {
      for (const s of Object.keys(reqMap[c]||{})) {
        const qty = clampInt(reqMap[c][s]); if (!qty) continue;
        const field = side === 'local' ? 'local_qty' : 'online_qty';
        await DB.prepare(
          `UPDATE quantities SET ${field} = ${field} - ? WHERE item_id=? AND colour=? AND size=?`
        ).bind(qty,id,c,s).run();
      }
    }
    if (side === 'local' && surtidosToWithdraw > 0) {
      try {
        await DB.prepare("UPDATE items SET surtidos_local = surtidos_local - ? WHERE id = ?").bind(surtidosToWithdraw,id).run();
      } catch {}
    }

    // Registrar historial
    const batchId = uuid();
    // Persist denormalised item information so that the history remains
    // meaningful even if the underlying item record is removed later on.
    const itemName  = String(item.name  || '');
    const itemCode  = String(item.code  || '');
    const itemCorte = String(item.corte || '');
    const itemLabel = String(item.label || '');
    // Try to insert with denormalised item fields. If the table hasn't been
    // migrated yet and these columns are missing, fall back to the older
    // schema which stores only batch_id, item_id and surtidos_local.
    let inserted = false;
    try {
      await DB.prepare(
        `INSERT INTO history_batches (batch_id, item_id, created_at, surtidos_local, item_name, item_code, item_corte, item_label)
         VALUES (?, ?, DATETIME('now'), ?, ?, ?, ?, ?)`
      ).bind(
        batchId,
        id,
        (side === 'local' ? surtidosToWithdraw : 0),
        itemName,
        itemCode,
        itemCorte,
        itemLabel
      ).run();
      inserted = true;
    } catch(e) {
      // Column might not exist in older schema: ignore and insert with legacy columns
    }
    if (!inserted) {
      await DB.prepare(
        "INSERT INTO history_batches (batch_id, item_id, created_at, surtidos_local) VALUES (?, ?, DATETIME('now'), ?)"
      ).bind(batchId,id,(side === 'local' ? surtidosToWithdraw : 0)).run();
    }

    const flat = flattenMap(reqMap);
    for (const ln of flat) {
      await DB.prepare(
        "INSERT INTO history_withdrawals (batch_id, side, color, size, qty) VALUES (?, ?, ?, ?, ?)"
      ).bind(batchId,side,ln.color,ln.size,ln.qty).run();
    }

    return json({ ok:true, batch_id:batchId, removed:{ side, items:flat, ...(side==='local'?{surtidos:surtidosToWithdraw}:{}) } });
  } catch(err) {
    return json({ ok:false, error:String(err) }, 500);
  }
}
