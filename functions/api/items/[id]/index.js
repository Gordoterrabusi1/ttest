// functions/api/items/[id]/index.js
// GET: detalle con matrices color×talle, PUT: actualizar metadatos/cantidades/surtidos, DELETE: eliminar ítem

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

function classifyLabel(raw) {
  const l = String(raw || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICIÓN") return "REPOSICION";
  return "NUEVO";
}
function sortSizes(a,b) {
  const rank={XS:1,S:2,M:3,L:4,XL:5,XXL:6};
  const ra=rank[a?.toUpperCase()]??null,rb=rank[b?.toUpperCase()]??null;
  if(ra && rb) return ra - rb;
  if(ra) return -1;
  if(rb) return 1;
  const na = Number(a), nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return String(a).localeCompare(String(b), 'es', { numeric: true });
}

function clampInt(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}

/* GET /api/items/:id */
export async function onRequestGet({ params, env }) {
  try {
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json({ ok:false, error:'invalid id' }, 400);
    const DB = dbFromEnv(env);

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
    if (!item) return json({ ok:false, error:'not found' }, 404);

    const rows = await DB.prepare(
      `SELECT colour AS color, size,
              COALESCE(local_qty,0)  AS local_qty,
              COALESCE(online_qty,0) AS online_qty
       FROM quantities WHERE item_id=? ORDER BY colour,size`
    ).bind(id).all().then(r=>r.results||[]);

    const quantities = {};
    const sizeSet = new Set();
    const colorSet = new Set();
    for (const r of rows) {
      const c = String(r.color||""); const s = String(r.size||"");
      colorSet.add(c); sizeSet.add(s);
      if (!quantities[c]) quantities[c] = {};
      quantities[c][s] = { local: Number(r.local_qty||0), online: Number(r.online_qty||0) };
    }
    // Recover stored canonical order for colours and sizes. These fields are
    // persisted as JSON strings in the items table. If available, they are
    // parsed and used directly; otherwise we fall back to the collected sets.
    let storedColours = [];
    let storedSizes   = [];
    try {
      if (item.colours) {
        const parsed = JSON.parse(item.colours);
        if (Array.isArray(parsed)) storedColours = parsed.map(s => String(s||'').trim()).filter(Boolean);
      }
    } catch {}
    try {
      if (item.sizes) {
        const parsed = JSON.parse(item.sizes);
        if (Array.isArray(parsed)) storedSizes = parsed.map(s => String(s||'').trim()).filter(Boolean);
      }
    } catch {}
    // Merge any colours or sizes observed in the quantities that are missing
    // from the stored lists, preserving order (stored first, new afterwards).
    const coloursList = [...storedColours];
    for (const c of colorSet) {
      if (!coloursList.includes(c)) coloursList.push(c);
    }
    const sizesList = [...storedSizes];
    for (const s of sizeSet) {
      if (!sizesList.includes(s)) sizesList.push(s);
    }
    return json({
      ok:true,
      item:{
        id:item.id,
        name:item.name,
        code:item.code,
        corte:item.corte,
        label: classifyLabel(item.label),
        sizes: sizesList,
        colours: coloursList,
        surtidos_local: Number(item.surtidos_local||0)
      },
      quantities
    });
  } catch(err) {
    return json({ ok:false, error:String(err) }, 500);
  }
}

/* PUT /api/items/:id */
export async function onRequestPut({ request, params, env }) {
  try {
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json({ ok:false, error:'invalid id' }, 400);
    const DB = dbFromEnv(env);

    let body = {};
    try { body = await request.json(); } catch {}
    // Metadatos
    const cur = await DB.prepare("SELECT name,code,corte,label,colours,sizes FROM items WHERE id=?").bind(id).first();
    if (!cur) return json({ ok:false, error:'not found' }, 404);
    // Determine next values for the main fields. We allow updating the
    // canonical colours/sizes arrays when provided as arrays. These are
    // serialised as JSON strings to preserve ordering.  If not supplied the
    // existing values are preserved.
    const next = {
      name:  body.name  ?? cur.name,
      code:  body.code  ?? cur.code,
      corte: body.corte ?? cur.corte,
      label: body.label != null ? classifyLabel(body.label) : cur.label,
      colours: cur.colours,
      sizes:   cur.sizes
    };
    if (Array.isArray(body.colours)) {
      const arr = body.colours.map(c => String(c||'').trim()).filter(Boolean);
      next.colours = JSON.stringify(arr);
    }
    if (Array.isArray(body.sizes)) {
      const arr = body.sizes.map(s => String(s||'').trim()).filter(Boolean);
      next.sizes = JSON.stringify(arr);
    }
    await DB.prepare(
      "UPDATE items SET name=?,code=?,corte=?,label=?,colours=?,sizes=? WHERE id=?"
    ).bind(next.name,next.code,next.corte,next.label,next.colours,next.sizes,id).run();

    // surtidos_local (si viene)
    if (Object.prototype.hasOwnProperty.call(body,'surtidos_local')) {
      const v = clampInt(body.surtidos_local);
      try {
        await DB.prepare("UPDATE items SET surtidos_local=? WHERE id=?").bind(v,id).run();
      } catch {}
    }

    // Cantidades
    // Acepta:
    // - body.quantities[color][size]={local,online}
    // - body.local[color][size] = number
    // - body.online[color][size] = number
    const target = {};
    if (body.quantities && typeof body.quantities === 'object') {
      for (const colour of Object.keys(body.quantities)) {
        const sz = body.quantities[colour]||{};
        for (const size of Object.keys(sz)) {
          const o = sz[size]||{};
          if (!target[colour]) target[colour]={};
          target[colour][size] = {
            local:  o.local  != null ? clampInt(o.local)  : undefined,
            online: o.online != null ? clampInt(o.online) : undefined
          };
        }
      }
    }
    if (body.local && typeof body.local === 'object') {
      for (const colour of Object.keys(body.local)) {
        const sz = body.local[colour]||{};
        for (const size of Object.keys(sz)) {
          const v = clampInt(sz[size]);
          if (!target[colour]) target[colour]={};
          target[colour][size] = target[colour][size] || {};
          target[colour][size].local = v;
        }
      }
    }
    if (body.online && typeof body.online === 'object') {
      for (const colour of Object.keys(body.online)) {
        const sz = body.online[colour]||{};
        for (const size of Object.keys(sz)) {
          const v = clampInt(sz[size]);
          if (!target[colour]) target[colour]={};
          target[colour][size] = target[colour][size] || {};
          target[colour][size].online = v;
        }
      }
    }

    const anyQty = Object.keys(target).length && Object.values(target).some(v=>Object.keys(v).length);
    if (!anyQty) return json({ ok:true });

    for (const colour of Object.keys(target)) {
      const szMap = target[colour] || {};
      for (const size of Object.keys(szMap)) {
        const part = szMap[size] || {};
        const exists = await DB.prepare(
          "SELECT local_qty,online_qty FROM quantities WHERE item_id=? AND colour=? AND size=?"
        ).bind(id, colour, size).first();
        if (exists) {
          const newLocal  = part.local  != null ? part.local  : Number(exists.local_qty  || 0);
          const newOnline = part.online != null ? part.online : Number(exists.online_qty || 0);
          await DB.prepare(
            "UPDATE quantities SET local_qty=?, online_qty=? WHERE item_id=? AND colour=? AND size=?"
          ).bind(newLocal,newOnline,id,colour,size).run();
        } else {
          const insLocal  = part.local  != null ? part.local  : 0;
          const insOnline = part.online != null ? part.online : 0;
          await DB.prepare(
            "INSERT INTO quantities (item_id, colour, size, local_qty, online_qty) VALUES (?, ?, ?, ?, ?)"
          ).bind(id, colour, size, insLocal, insOnline).run();
        }
      }
    }

    return json({ ok:true });
  } catch(err) {
    return json({ ok:false, error:String(err) }, 500);
  }
}

/* DELETE /api/items/:id */
export async function onRequestDelete({ params, env }) {
  try {
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json({ ok:false, error:'invalid id' }, 400);
    const DB = dbFromEnv(env);
    // We perform a soft-delete to preserve history.  Before modifying the item
    // record, detach history_batches rows from the item by setting item_id to
    // NULL.  This ensures that even if the underlying table is configured
    // with ON DELETE CASCADE, the history will not be removed when the
    // item row is modified or removed.
    // Determine if the history_batches table contains denormalised item
    // metadata (item_name column).  Only detach item_id when these
    // columns exist; otherwise leaving item_id unchanged allows the
    // history to persist through a soft delete in older schemas.
    let canDetach = false;
    try {
      // Attempt to query the item_name column; if it exists, the query will
      // succeed and set canDetach = true.  If it fails (no such column),
      // catch will skip detaching.
      await DB.prepare("SELECT item_name FROM history_batches LIMIT 1").first();
      canDetach = true;
    } catch {}
    if (canDetach) {
      try {
        // Before detaching, backfill denormalised item fields for any existing
        // history records of this item that might not have them populated yet.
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
          ).bind(cur.name||'', cur.code||'', cur.corte||'', String(cur.label||''), id).run();
        }
      } catch {}
      try {
        await DB.prepare("UPDATE history_batches SET item_id = NULL WHERE item_id = ?").bind(id).run();
      } catch {}
    }
    // A unique dummy identifier ensures there are no conflicts with other items
    // (name and code have UNIQUE constraints).  Append the timestamp for
    // additional uniqueness in case multiple deletions occur rapidly.
    const ts = Date.now().toString(36);
    const dummy = `__deleted_${id}_${ts}`;
    try {
      // Clear quantities so the stock no longer appears on the dashboard
      await DB.prepare("UPDATE quantities SET local_qty=0, online_qty=0 WHERE item_id=?").bind(id).run();
    } catch {}
    try {
      // Preserve colours and sizes.  Only update the identifying fields and
      // mark the label as DELETED.  We do not delete the row to avoid
      // triggering cascades in older schemas.
      await DB.prepare(
        "UPDATE items SET name=?, code=?, corte=?, label=?, surtidos_local=0 WHERE id=?"
      ).bind(dummy, dummy, '', 'DELETED', id).run();
    } catch (err) {
      // If the update fails (for example, due to a unique constraint), fall back
      // to removing quantities and the item as originally intended.  This may
      // trigger cascades, but we have already detached history_batches.
      try { await DB.prepare("DELETE FROM quantities WHERE item_id=?").bind(id).run(); } catch {}
      try { await DB.prepare("DELETE FROM items WHERE id=?").bind(id).run(); } catch {}
    }
    return json({ ok:true });
  } catch(err) {
    return json({ ok:false, error:String(err) }, 500);
  }
}
