// functions/api/history/[batchId]/index.js
// GET: detalle de un batch (cantidades por color/talle, surtidos)
// DELETE: elimina el batch (líneas + cabecera)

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

function normLabel(raw) {
  const l = String(raw || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICIÓN") return "REPOSICION";
  return "NUEVO";
}
function clampInt(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}

/* GET /api/history/:id */
export async function onRequestGet({ params, env }) {
  try {
    const DB = dbFromEnv(env);
    const batchId = String(params?.id || '').trim();
    if (!batchId) return json({ ok:false, error:'invalid batchId' }, 400);

    // Fetch header and denormalised item info. Use LEFT JOIN so that the
    // batch is returned even if the originating item has been deleted. The
    // denormalised fields from history_batches (item_name,item_code,item_corte,
    // item_label) preserve the original details. COALESCE picks the live item
    // fields when present.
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
      // Fallback to the old schema: join items for current data only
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
    if (!head) return json({ ok:false, error:'not found' }, 404);

    const lines = await DB.prepare(
      `SELECT side, color, size, qty
       FROM history_withdrawals
       WHERE batch_id = ?
       ORDER BY side, color, size`
    ).bind(batchId).all().then(r => r.results || []);

    // Build maps of quantities per side, and collect sets of colours and sizes.
    const localMap  = {};
    const onlineMap = {};
    const colourSet = new Set();
    const sizeSet   = new Set();
    let totalLocal  = 0;
    let totalOnline = 0;

    for (const ln of lines) {
      const side = String(ln.side || '').toLowerCase();
      const colour = String(ln.color || '');
      const size   = String(ln.size  || '');
      const qty    = clampInt(ln.qty);
      if (!qty) continue;
      colourSet.add(colour);
      sizeSet.add(size);
      if (side === 'local') {
        if (!localMap[colour]) localMap[colour] = {};
        localMap[colour][size] = (localMap[colour][size] || 0) + qty;
        totalLocal += qty;
      } else if (side === 'online') {
        if (!onlineMap[colour]) onlineMap[colour] = {};
        onlineMap[colour][size] = (onlineMap[colour][size] || 0) + qty;
        totalOnline += qty;
      }
    }

    // Determine canonical order of colours and sizes. When the item row
    // still exists, we attempt to fetch the stored colours and sizes
    // (serialized as JSON) so that the history display matches the order
    // originally registered in the dashboard.  We then append any
    // additional colours/sizes observed in this batch that are not part
    // of the canonical arrays.
    let canonicalColours = [];
    let canonicalSizes   = [];
    const itemId = head.hb_item_id;
    if (itemId) {
      try {
        const itemRow = await DB.prepare("SELECT colours, sizes FROM items WHERE id = ?").bind(itemId).first();
        if (itemRow) {
          if (itemRow.colours) {
            try {
              const arr = JSON.parse(itemRow.colours);
              if (Array.isArray(arr)) canonicalColours = arr.map(c => String(c || '').trim()).filter(Boolean);
            } catch {}
          }
          if (itemRow.sizes) {
            try {
              const arr = JSON.parse(itemRow.sizes);
              if (Array.isArray(arr)) canonicalSizes = arr.map(s => String(s || '').trim()).filter(Boolean);
            } catch {}
          }
        }
      } catch {}
    }
    // Build ordered lists by starting with canonical lists and appending
    // any colours/sizes not already included.  This preserves the
    // original order when available while still showing unexpected
    // values.
    const orderedColours = [...canonicalColours];
    for (const c of colourSet) {
      if (!orderedColours.includes(c)) orderedColours.push(c);
    }
    const orderedSizes = [...canonicalSizes];
    for (const s of sizeSet) {
      if (!orderedSizes.includes(s)) orderedSizes.push(s);
    }

    return json({
      ok:true,
      batch: {
        id: head.batch_id,
        created_at: head.created_at,
        surtidos_local: clampInt(head.surtidos_local),
        item: {
          id: head.hb_item_id || null,
          name: head.item_name || '',
          code: head.item_code || '',
          corte: head.item_corte || '',
          label: normLabel(head.item_label)
        }
      },
      local: {
        quantities: localMap,
        total: totalLocal,
        ...(clampInt(head.surtidos_local) > 0 ? { surtidos: clampInt(head.surtidos_local) } : {})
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
        sizes:   orderedSizes
      }
    });
  } catch(err) {
    return json({ ok:false, error:String(err) }, 500);
  }
}

/* DELETE /api/history/:id */
export async function onRequestDelete({ params, env }) {
  try {
    const DB = dbFromEnv(env);
    const batchId = String(params?.id || '').trim();
    if (!batchId) return json({ ok:false, error:'invalid batchId' }, 400);
    await DB.prepare("DELETE FROM history_withdrawals WHERE batch_id=?").bind(batchId).run();
    await DB.prepare("DELETE FROM history_batches WHERE batch_id=?").bind(batchId).run();
    return json({ ok:true });
  } catch(err) {
    return json({ ok:false, error:String(err) }, 500);
  }
}
