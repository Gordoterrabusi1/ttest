// add.js — Alta de artículos (modo manual / modo auto)
// - “Generar tabla” crea inputs según colores/talles
// - submit arma body.quantities { COLOUR: { SIZE: {local,online} } }
// - Envío a /api/items

(function () {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const E = {
    form: byId("add-form"),
    gen: byId("generate-table"),
    tables: byId("tables-container"),
    clear: byId("clear-form"),
  };
  function renderEmptyState() {
    if (E.tables) {
      E.tables.innerHTML = '<div class="add-dynamic-empty"><strong>Sin tabla generada</strong>Usá "Generar tabla" para crear las combinaciones de color y talle.</div>';
    }
  }
  renderEmptyState();

  function plural(count, singular, pluralForm) {
    if (count === 1) return singular;
    if (pluralForm) return pluralForm;
    return `${singular}s`;
  }

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  // presets de talles (S,M,L o numéricos para jeans)
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sizes]');
    if (!b) return;
    e.preventDefault();
    const target = byId('sizes');
    if (target) target.value = String(b.getAttribute('data-sizes')||'');
  });

  const val = (id) => (byId(id)?.value ?? "").trim();
  const list = (v) =>
    String(v)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  const up = (s) => String(s || "").toUpperCase();

  // Toast interno ligero
  function showToast(msg, type = 'info') {
    let host = document.getElementById('toast-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'toast-host';
      Object.assign(host.style, {
        position:'fixed', left:'50%', bottom:'18px', transform:'translateX(-50%)', zIndex:2000,
        display:'flex', gap:'8px', flexDirection:'column', alignItems:'center'
      });
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = String(msg || '');
    Object.assign(el.style, {
      background: type==='error'?'#ef4444':(type==='success'?'#16a34a':'#0ea5e9'),
      color:'#fff', padding:'10px 14px', borderRadius:'10px', fontWeight:'800', boxShadow:'0 6px 16px rgba(0,0,0,.25)'
    });
    host.appendChild(el);
    setTimeout(()=>{ el.style.opacity='0'; el.style.transition='opacity .25s'; }, 2200);
    setTimeout(()=>{ el.remove(); }, 2500);
  }

  // Ordena talles “humanamente”: XS<S<M<L<XL<XXL y numéricos por valor
  const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];
  function sortSizes(arr) {
    const cleaned = (arr||[]).map(String);
    // Si la lista es S/M/L (o subset), forzar ese orden explícito
    const set = new Set(cleaned.map(up));
    const onlySML = ['S','M','L'].every(k => set.has(k)) && set.size <= 3;
    if (onlySML) return ['S','M','L'];
    return [...cleaned].sort((a, b) => {
      const A = up(a);
      const B = up(b);
      const ai = SIZE_ORDER.indexOf(A);
      const bi = SIZE_ORDER.indexOf(B);
      const aNum = Number(A);
      const bNum = Number(B);
      const aIsNum = Number.isFinite(aNum);
      const bIsNum = Number.isFinite(bNum);
      if (!aIsNum && !bIsNum && ai >= 0 && bi >= 0) return ai - bi;
      if (aIsNum && bIsNum) return aNum - bNum;
      if (aIsNum && !bIsNum) return 1;
      if (!aIsNum && bIsNum) return -1;
      return A.localeCompare(B, undefined, { numeric: true });
    });
  }

  function allNumericSizes(arr) {
    if (!Array.isArray(arr) || !arr.length) return false;
    return arr.every(s => /^\d+$/.test(String(s||'')));
  }

  // Guardamos los “canon” para leerlos en submit
  function setCanon(coloursUC, sizesUC) {
    E.tables.dataset.colours = JSON.stringify(coloursUC);
    E.tables.dataset.sizes = JSON.stringify(sizesUC);
  }
  function getCanon() {
    let colours = [];
    let sizes = [];
    try {
      colours = JSON.parse(E.tables.dataset.colours || "[]");
      sizes = JSON.parse(E.tables.dataset.sizes || "[]");
    } catch (_) {}
    return { colours, sizes };
  }

  function makeQtyInput(name, value = 0) {
    const i = document.createElement("input");
    i.type = "number";
    i.min = "0";
    i.step = "1";
    i.value = String(value);
    i.name = name;
    i.inputMode = "numeric";
    i.className = "add-qty qty";
    return i;
  }

  // Tablas para modo MANUAL (Local y Online)
  function buildManualTables(coloursUC, sizesUC, layout) {
    const createCard = (title, prefix) => {
      const card = document.createElement('div');
      card.className = 'add-manual-card';

      const heading = document.createElement('h3');
      heading.className = 'add-manual-title';
      heading.textContent = title;
      card.appendChild(heading);

      const table = document.createElement('table');
      table.className = 'add-manual-table';

      const thead = document.createElement('thead');
      const headRow = document.createElement('tr');
      const thColour = document.createElement('th');
      thColour.textContent = 'Color';
      headRow.appendChild(thColour);
      for (const size of sizesUC) {
        const th = document.createElement('th');
        th.textContent = size;
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      for (const colour of coloursUC) {
        const tr = document.createElement('tr');
        const tdColour = document.createElement('td');
        tdColour.textContent = colour;
        tr.appendChild(tdColour);
        for (const size of sizesUC) {
          const td = document.createElement('td');
          td.appendChild(makeQtyInput(`${prefix}-${colour}-${size}`));
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);

      card.appendChild(table);
      return card;
    };

    layout.appendChild(createCard('Local', 'local'));
    layout.appendChild(createCard('Online', 'online'));
  }

  // Tabla para modo AUTO (totales por talle y color)
  function buildAutoTable(coloursUC, sizesUC, layout) {
    const autoCard = document.createElement('div');
    autoCard.className = 'add-auto-table';

    const note = document.createElement('p');
    note.className = 'add-generated-note';
    note.textContent = 'Ingresá el total por cada combinación de color y talle. Online se ajusta a múltiplos de 5 y el resto va a Local.';
    autoCard.appendChild(note);

    const table = document.createElement('table');
    table.className = 'add-table';
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const thColour = document.createElement('th');
    thColour.textContent = 'Color';
    headRow.appendChild(thColour);
    for (const size of sizesUC) {
      const th = document.createElement('th');
      th.textContent = size;
      headRow.appendChild(th);
    }
    const thTotal = document.createElement('th');
    thTotal.textContent = 'Total';
    headRow.appendChild(thTotal);
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const colour of coloursUC) {
      const tr = document.createElement('tr');
      const tdColour = document.createElement('td');
      tdColour.textContent = colour;
      tr.appendChild(tdColour);
      for (const size of sizesUC) {
        const td = document.createElement('td');
        td.appendChild(makeQtyInput(`auto-${colour}-${size}`));
        tr.appendChild(td);
      }
      const tdSum = document.createElement('td');
      tdSum.className = 'add-auto-row-sum';
      tdSum.textContent = '0';
      tr.appendChild(tdSum);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    autoCard.appendChild(table);
    layout.appendChild(autoCard);

    const previewWrap = document.createElement('div');
    previewWrap.className = 'add-auto-preview';

    const makePreviewCard = (label, id) => {
      const card = document.createElement('div');
      card.className = 'add-preview-card';
      const title = document.createElement('h4');
      title.textContent = label;
      card.appendChild(title);
      const tbl = document.createElement('table');
      tbl.className = 'add-preview-table';
      tbl.id = id;
      card.appendChild(tbl);
      return card;
    };

    previewWrap.appendChild(makePreviewCard('Local', 'prev-local'));
    previewWrap.appendChild(makePreviewCard('Online', 'prev-online'));
    layout.appendChild(previewWrap);

    const previewLocal = previewWrap.querySelector('#prev-local');
    const previewOnline = previewWrap.querySelector('#prev-online');

    function ceilTo5(n) { return Math.ceil(n / 5) * 5; }
    function floorTo5(n) { return Math.floor(n / 5) * 5; }

    function compute(colours, sizes) {
      const map = {};
      for (const colour of colours) {
        map[colour] = {};
        for (const size of sizes) {
          const n = Number(document.querySelector(`[name="auto-${colour}-${size}"]`)?.value || 0);
          const tot = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
          const limit = floorTo5(tot);
          const candUp = Math.min(ceilTo5(tot / 2), limit);
          const candDown = floorTo5(tot / 2);
          const diffUp = Math.abs(tot - 2 * candUp);
          const diffDown = Math.abs(tot - 2 * candDown);
          const onlineQty = (candUp >= 0 && (diffUp < diffDown || diffUp === diffDown)) ? candUp : candDown;
          const localQty = tot - onlineQty;
          map[colour][size] = { local: localQty, online: onlineQty };
        }
      }
      return map;
    }

    function renderPreview(map, side, host) {
      if (!host) return;
      const colours = Object.keys(map);
      const sizes = sizesUC;
      let html = '<thead><tr><th>' + esc(side) + '</th>' + sizes.map((s) => `<th>${esc(s)}</th>`).join('') + '<th>Total</th></tr></thead><tbody>';
      for (const colour of colours) {
        let rowTotal = 0;
        html += `<tr><td>${esc(colour)}</td>`;
        for (const size of sizes) {
          const value = Number(map[colour]?.[size]?.[side] || 0);
          rowTotal += value;
          html += `<td>${value}</td>`;
        }
        html += `<td>${rowTotal}</td></tr>`;
      }
      let grand = 0;
      html += '<tr><td>Total</td>';
      for (const size of sizes) {
        let column = 0;
        for (const colour of colours) column += Number(map[colour]?.[size]?.[side] || 0);
        grand += column;
        html += `<td>${column}</td>`;
      }
      html += `<td>${grand}</td></tr></tbody>`;
      host.innerHTML = html;
    }

    function updateRowSums() {
      table.querySelectorAll('tbody tr').forEach((tr) => {
        const inputs = tr.querySelectorAll('input.add-qty');
        let sum = 0;
        inputs.forEach((input) => { sum += Math.max(0, Math.floor(Number(input.value || 0))); });
        const cell = tr.querySelector('.add-auto-row-sum');
        if (cell) cell.textContent = String(sum);
      });
    }

    function updatePreview() {
      const map = compute(coloursUC, sizesUC);
      updateRowSums();
      renderPreview(map, 'local', previewLocal);
      renderPreview(map, 'online', previewOnline);
    }

    table.querySelectorAll('input[name^="auto-"]').forEach((input) => {
      input.addEventListener('input', updatePreview);
    });

    updatePreview();
  }

  // === Listeners ===

  // Generar tablas (solo el modo elegido)
  E.gen?.addEventListener("click", (e) => {
    e.preventDefault();
    const coloursUC = list(val("colours")).map(up);
    const rawSizes = list(val("sizes"));
    // Validar que no haya mezcla numérica y alfabética
    const hasNum = rawSizes.some(s => /^\d+$/.test(String(s||'')));
    const hasAlpha = rawSizes.some(s => /[a-zA-Z]/.test(String(s||'')));
    if (hasNum && hasAlpha) { showToast('No mezcles talles numéricos con letras', 'error'); return; }
    const sizesUC = sortSizes(rawSizes.map(up));
    const mode =
      document.querySelector('input[name="mode"]:checked')?.value || "auto";

    if (!coloursUC.length || !sizesUC.length) {
      showToast("Completá Colores y Talles.", 'error');
      return;
    }

    setCanon(coloursUC, sizesUC);
    if (!E.tables) return;
    E.tables.innerHTML = '';

    const coloursCount = coloursUC.length;
    const sizesCount = sizesUC.length;
    const summaryText = `<strong>${coloursCount}</strong> ${plural(coloursCount, 'color', 'colores')} · <strong>${sizesCount}</strong> ${plural(sizesCount, 'talle', 'talles')}`;

    if (mode === 'auto') {
      const wrapper = document.createElement('div');
      wrapper.className = 'add-generated add-generated-auto';

      const head = document.createElement('div');
      head.className = 'add-generated-head';
      const title = document.createElement('h3');
      title.className = 'add-generated-title';
      title.textContent = 'Modo automático';
      const desc = document.createElement('p');
      desc.className = 'add-generated-desc';
      desc.textContent = 'Distribuye automáticamente entre Local y Online respetando múltiplos de 5.';
      const summary = document.createElement('p');
      summary.className = 'add-auto-summary';
      summary.innerHTML = summaryText;
      head.appendChild(title);
      head.appendChild(desc);
      head.appendChild(summary);
      wrapper.appendChild(head);

      const layout = document.createElement('div');
      layout.className = 'add-auto-layout';
      wrapper.appendChild(layout);

      E.tables.appendChild(wrapper);
      buildAutoTable(coloursUC, sizesUC, layout);
    } else {
      const wrapper = document.createElement('div');
      wrapper.className = 'add-generated add-generated-manual';

      const head = document.createElement('div');
      head.className = 'add-generated-head';
      const title = document.createElement('h3');
      title.className = 'add-generated-title';
      title.textContent = 'Modo manual';
      const desc = document.createElement('p');
      desc.className = 'add-generated-desc';
      desc.textContent = 'Ingresá cantidades exactas para cada canal por color y talle.';
      const summary = document.createElement('p');
      summary.className = 'add-auto-summary';
      summary.innerHTML = summaryText;
      head.appendChild(title);
      head.appendChild(desc);
      head.appendChild(summary);
      wrapper.appendChild(head);

      const layout = document.createElement('div');
      layout.className = 'add-manual-layout';
      wrapper.appendChild(layout);

      E.tables.appendChild(wrapper);
      buildManualTables(coloursUC, sizesUC, layout);
    }
  });

  // Submit Alta
  E.form?.addEventListener("submit", async (ev) => {
    ev.preventDefault();

    const { colours, sizes } = getCanon();
    if (!colours.length || !sizes.length) {
      showToast("Primero generá la tabla.", 'error');
      return;
    }

    const mode =
      document.querySelector('input[name="mode"]:checked')?.value || "auto";

    const body = {
      name: val("name"),
      code: val("code"),
      corte: val("corte"),
      label: val("labelInput"), // NUEVO | REPOSICION | STOCK
      colours,
      sizes,
      surtidos: Number(val("surtidos") || 0),
      mode,
    };

    // Construimos body.quantities según modo
    if (mode === "manual") {
      // En modo manual, recolectamos las cantidades tal y como las ingresó
      // el usuario para cada combinación de color/talle en las tablas de
      // Local y Online. Las cantidades se normalizan a enteros no
      // negativos. Cualquier valor no numérico se considera cero.
      const quantities = {};
      for (const colour of colours) {
        quantities[colour] = {};
        for (const s of sizes) {
          const l = Number(
            document.querySelector(`[name="local-${colour}-${s}"]`)?.value || 0
          );
          const o = Number(
            document.querySelector(`[name="online-${colour}-${s}"]`)?.value || 0
          );
          quantities[colour][s] = {
            local: Number.isFinite(l) ? Math.max(0, Math.floor(l)) : 0,
            online: Number.isFinite(o) ? Math.max(0, Math.floor(o)) : 0,
          };
        }
      }
      body.quantities = quantities;
    } else {
      // AUTO: por celda (talle/color). Online múltiplos de 5; redondea la mitad hacia arriba sin exceder el total.
      const ceilTo5 = (n) => Math.ceil(n/5)*5;
      const floorTo5 = (n) => Math.floor(n/5)*5;
      const quantities = {};
      for (const colour of colours) {
        quantities[colour] = {};
        for (const s of sizes) {
          const n = Number(document.querySelector(`[name="auto-${colour}-${s}"]`)?.value || 0);
          const tot = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
          const limit = floorTo5(tot);
          const candUp = Math.min(ceilTo5(tot/2), limit);
          const candDown = floorTo5(tot/2);
          const diffUp = Math.abs(tot - 2 * candUp);
          const diffDown = Math.abs(tot - 2 * candDown);
          const onlineQty = (candUp >= 0 && (diffUp < diffDown || diffUp === diffDown)) ? candUp : candDown;
          const localQty  = tot - onlineQty;
          quantities[colour][s] = { local: localQty, online: onlineQty };
        }
      }
      body.quantities = quantities;
    }

    // Validación mínima
    if (!body.name || !body.code) {
      showToast("Completá nombre y código.", 'error');
      return;
    }

    try {
      const btn = E.form.querySelector('button[type="submit"]');
      const old = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
      const res = await fetch("/api/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) {
        showToast(`No se pudo guardar: ${j.error || res.status}`, 'error');
        if (btn) { btn.disabled = false; btn.textContent = old || 'Guardar Artículo'; }
        return;
      }
      showToast("Artículo guardado con éxito", 'success');
      // Limpieza rápida
      E.form.reset();
      renderEmptyState();
      setCanon([], []);
      if (btn) { btn.disabled = false; btn.textContent = old || 'Guardar Artículo'; }
    } catch (err) {
      console.error(err);
      showToast("Error inesperado al guardar.", 'error');
    }
  });

  // Limpiar
  E.clear?.addEventListener("click", (e) => {
    e.preventDefault();
    E.form?.reset();
    renderEmptyState();
    setCanon([], []);
  });
})();
