// functions/api/export/sheets.js
// Construye matrices color×talle desde D1 y envía al Apps Script.
// GET  → devuelve el payload
// POST → envía el payload a Google Sheets via Apps Script (webapp)

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function dbFromEnv(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error(
      'D1 binding not found. Configurá [[d1_databases]] con binding = "DB" (o INVENTARIO_DB / inventario_paez).'
    );
  }
  return db;
}

function labelOf(v) {
  const l = String(v || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICIÓN") return "REPOSICION";
  return "NUEVO";
}

function sortSizes(a, b) {
  const rank = { XS: 1, S: 2, M: 3, L: 4, XL: 5, XXL: 6 };
  const ra = rank[a?.toUpperCase()] ?? null, rb = rank[b?.toUpperCase()] ?? null;
  if (ra && rb) return ra - rb;
  if (ra) return -1;
  if (rb) return 1;
  const na = Number(a), nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return String(a).localeCompare(String(b), 'es', { numeric: true });
}

async function buildFromDB(env) {
  const DB = dbFromEnv(env);

  const items = (await DB.prepare(
    "SELECT id,name,code,corte,label,colours,sizes FROM items ORDER BY UPPER(name)"
  ).all()).results || [];

  if (!items.length) {
    return {
      generatedAt: new Date().toISOString(),
      local: { NUEVO:[], REPOSICION:[], STOCK:[] },
      online:{ NUEVO:[], REPOSICION:[], STOCK:[] }
    };
  }

  const qrows = (await DB.prepare(
    `SELECT item_id, colour AS colour, size,
            COALESCE(local_qty,0)  AS local,
            COALESCE(online_qty,0) AS online
     FROM quantities ORDER BY item_id, colour, size`
  ).all()).results || [];

  const blocks = new Map();
  for (const it of items) {
    // Parse stored canonical lists for colours and sizes, preserving order.
    let storedColours = [];
    let storedSizes   = [];
    try {
      if (it.colours) {
        const parsed = JSON.parse(it.colours);
        if (Array.isArray(parsed)) storedColours = parsed.map(c=>String(c||'').trim()).filter(Boolean);
      }
    } catch {}
    try {
      if (it.sizes) {
        const parsed = JSON.parse(it.sizes);
        if (Array.isArray(parsed)) storedSizes = parsed.map(s=>String(s||'').trim()).filter(Boolean);
      }
    } catch {}
    blocks.set(it.id, {
      name: it.name || '',
      code: it.code || '',
      corte: it.corte || '',
      label: labelOf(it.label),
      storedColours,
      storedSizes,
      sizes: new Set(),
      colours: new Set(),
      qLocal: {},
      qOnline: {},
    });
  }

  for (const r of qrows) {
    if (!blocks.has(r.item_id)) continue;
    const b = blocks.get(r.item_id);
    const c = String(r.colour || "");
    const s = String(r.size   || "");
    b.sizes.add(s);
    b.colours.add(c);
    if (!b.qLocal[c])  b.qLocal[c]  = {};
    if (!b.qOnline[c]) b.qOnline[c] = {};
    b.qLocal[c][s]  = Number(r.local  || 0);
    b.qOnline[c][s] = Number(r.online || 0);
  }

  const result = {
    generatedAt: new Date().toISOString(),
    local:  { NUEVO: [], REPOSICION: [], STOCK: [] },
    online: { NUEVO: [], REPOSICION: [], STOCK: [] },
  };

  for (const b of blocks.values()) {
    // Determine canonical order for colours and sizes. Use the stored order
    // if available, appending any observed values that were not originally
    // declared. Otherwise fall back to the collected sets.
    const colours = [...b.storedColours];
    for (const c of b.colours) {
      if (!colours.includes(c)) colours.push(c);
    }
    const sizes = [...b.storedSizes];
    for (const s of b.sizes) {
      if (!sizes.includes(s)) sizes.push(s);
    }
    // Local
    let sumLocal = 0;
    colours.forEach(c => sizes.forEach(sz => sumLocal += Number(b.qLocal?.[c]?.[sz] || 0)));
    if (sumLocal > 0) {
      const q = {};
      for (const c of colours) {
        q[c] = {};
        for (const s of sizes) q[c][s] = Number(b.qLocal?.[c]?.[s] || 0);
      }
      result.local[b.label].push({ name:b.name, code:b.code, corte:b.corte, label:b.label, sizes, colours, q });
    }
    // Online
    let sumOn = 0;
    colours.forEach(c => sizes.forEach(sz => sumOn += Number(b.qOnline?.[c]?.[sz] || 0)));
    if (sumOn > 0) {
      const q = {};
      for (const c of colours) {
        q[c] = {};
        for (const s of sizes) q[c][s] = Number(b.qOnline?.[c]?.[s] || 0);
      }
      result.online[b.label].push({ name:b.name, code:b.code, corte:b.corte, label:b.label, sizes, colours, q });
    }
  }
  return result;
}

async function postToScript(env, payload) {
  if (!env.SHEETS_WEBAPP_URL || !env.SHEETS_SECRET) {
    throw new Error("SHEETS_WEBAPP_URL o SHEETS_SECRET no configurados.");
  }
  const res = await fetch(env.SHEETS_WEBAPP_URL, {
    method:'POST',
    headers:{ 'Content-Type':'application/json' },
    body: JSON.stringify({ secret: env.SHEETS_SECRET, ...payload })
  });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = null; }
  return { ok: res.ok && j?.ok === true, status: res.status, body: text };
}

export async function onRequestGet({ env }) {
  try {
    const data = await buildFromDB(env);
    return json({ ok:true, ...data });
  } catch(err) {
    return json({ ok:false, error:String(err) }, 500);
  }
}

export async function onRequestPost({ env }) {
  try {
    const data = await buildFromDB(env);
    const pushed = await postToScript(env, data);
    if (!pushed.ok) {
      return json({ ok:false, status:pushed.status, body:pushed.body }, 500);
    }
    return json({ ok:true });
  } catch(err) {
    return json({ ok:false, error:String(err) }, 500);
  }
}
