// weekly.js — vista semanal con estados vacía, previa y cargada

const E = (id) => document.getElementById(id);

const LOCAL_OPTS  = ["", "FERNANDO", "VALENTIN"];
const ONLINE_OPTS = ["", "MATIAS", "MARCOS"];

const state = {
  parsed: { range: "", rows: [] },
  saved:  { batchId: null, range: "", rows: [] },
  editing: false,
  autosaveTimer: null,
  view: 'local', // 'local' | 'online'
  ready: false
};

const fmtInt = (n) => Number.isFinite(+n) ? (+n).toLocaleString('es-AR') : '0';
const WeeklyColourUtils = (typeof window !== 'undefined' ? window.ColourUtils : globalThis.ColourUtils) || {};
const buildColourSwatchStyle = WeeklyColourUtils.buildColourSwatchStyle || ((raw) => {
  const value = String(raw ?? '').trim();
  if (!value) return 'background-color: #E2E8F0;';
  if (/^#(?:[0-9a-f]{3,8})$/i.test(value)) return `background-color: ${value.toUpperCase()};`;
  return 'background-color: #CBD5F5;';
});

const normKey = (a, c, n) =>
  `${String(a || '').trim()}|||${String(c || '').trim()}|||${String(n || '').trim().toUpperCase()}`;

function ensureReady() {
  if (!state.ready) {
    state.ready = true;
  }
}

function parseBlock(block, rangeHint = "") {
  const lines = (block || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  let range = rangeHint;
  for (const ln of lines.slice(0, 2)) {
    const m = ln.match(/CRONOGRAMA\s+(\d{1,2}\/\d{1,2})\s*-\s*(\d{1,2}\/\d{1,2})/i);
    if (m) { range = `${m[1]} - ${m[2]}`; break; }
  }
  const rows = []; const errors = [];
  const re = /^\s*([^,]+?)\s*,\s*(\d{3,7})(?:\s*\((\d{2,7})\))?\s*,\s*([^,]+?)\s*,\s*([^,]+?)\s*,\s*([0-9A-ZÁÉÍÓÚÜÑ]{1,4})\s*$/i;
  lines.forEach((ln, idx) => {
    if (/^CRONOGRAMA\s+/i.test(ln)) return;
    const m = ln.match(re);
    if (!m) { errors.push({ line: idx + 1, text: ln }); return; }
    const [_, dia, articulo, corte, nombre, clase, piso] = m;
    rows.push({
      dia: dia.trim(),
      articulo: articulo.trim(),
      corte: (corte || '').trim(),
      nombre: nombre.trim(),
      clase: clase.trim(),
      piso: piso.trim(),
      local: "",
      online: "",
      repo: false
    });
  });
  return { range, rows, errors };
}

function optionTemplate(opts, selected) {
  return opts.map(o => `<option ${o === selected ? 'selected' : ''}>${o}</option>`).join('');
}

function createStructCell({ tr, rows, rowIndex, key, value, disableStruct, mayLink }) {
  const td = document.createElement('td');
  td.className = 'weekly-cell weekly-cell-struct';
  if (disableStruct) {
    const span = document.createElement('span');
    span.className = 'weekly-cell-text';
    span.textContent = value || '';
    if (mayLink) {
      const wrap = document.createElement('span');
      wrap.className = 'maybe-link';
      wrap.dataset.which = key;
      wrap.appendChild(span);
      td.appendChild(wrap);
    } else {
      td.appendChild(span);
    }
  } else {
    const input = document.createElement('input');
    input.className = 'weekly-cell-input';
    input.value = value || '';
    input.dataset.k = key;
    input.addEventListener('input', (e) => {
      rows[rowIndex][key] = e.target.value;
    });
    if (mayLink) {
      const wrap = document.createElement('span');
      wrap.className = 'maybe-link';
      wrap.dataset.which = key;
      wrap.appendChild(input);
      td.appendChild(wrap);
    } else {
      td.appendChild(input);
    }
  }
  return td;
}

function createSelectCell({ rows, rowIndex, key, options, value, disableMeta }) {
  const td = document.createElement('td');
  td.className = 'weekly-cell weekly-cell-meta';
  const select = document.createElement('select');
  select.className = 'weekly-select';
  select.dataset.k = key;
  select.innerHTML = optionTemplate(options, value);
  if (disableMeta) select.disabled = true;
  select.addEventListener('change', (e) => {
    rows[rowIndex][key] = e.target.value;
    if (state.saved.batchId && !state.editing) queueAutosave();
  });
  td.appendChild(select);
  return td;
}

function createRepoCell({ rows, rowIndex, value, disableMeta }) {
  const td = document.createElement('td');
  td.className = 'weekly-cell weekly-cell-meta text-center';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.k = 'repo';
  btn.className = 'weekly-repo-btn';
  btn.setAttribute('aria-pressed', String(!!value));
  btn.disabled = !!disableMeta;
  const setVisual = (active) => {
    btn.classList.toggle('is-active', active);
    btn.innerHTML = active
      ? '<svg class="w-4 h-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>'
      : '<svg class="w-4 h-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>';
  };
  setVisual(!!value);
  btn.addEventListener('click', () => {
    if (disableMeta) return;
    const next = !rows[rowIndex].repo;
    rows[rowIndex].repo = next;
    setVisual(next);
    btn.setAttribute('aria-pressed', String(next));
    if (state.saved.batchId && !state.editing) queueAutosave();
  });
  td.appendChild(btn);
  return td;
}

function buildTable(rows, { disableStruct = false, disableMeta = false, mode = 'preview', view = 'local' } = {}) {
  if (!rows.length) return null;
  const table = document.createElement('table');
  table.className = `weekly-table ${mode === 'saved' ? 'weekly-table-saved' : 'weekly-table-preview'}`;

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  const headLabels = mode === 'saved'
    ? ['Día', 'Nombre', 'Etiqueta', 'Detalles', 'Piso', view === 'local' ? 'Asignado (Local)' : 'Asignado (Online)', 'Confirmado']
    : ['Día', 'Artículo', 'Corte', 'Nombre', 'Clase', 'Piso', 'Local', 'Online', 'Repo'];
  headLabels.forEach(lbl => {
    const th = document.createElement('th');
    th.textContent = lbl;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');

  rows.forEach((row, idx) => {
    const tr = document.createElement('tr');
    tr.className = 'weekly-table-row';

    if (mode === 'saved') {
      tr.appendChild(createStructCell({ tr, rows, rowIndex: idx, key: 'dia', value: row.dia, disableStruct, mayLink: false }));
      tr.appendChild(createStructCell({ tr, rows, rowIndex: idx, key: 'nombre', value: row.nombre, disableStruct, mayLink: true }));

      const claseTd = document.createElement('td');
      claseTd.className = 'weekly-cell weekly-cell-clase';
      if (disableStruct) {
        const badge = document.createElement('span');
        badge.className = 'weekly-chip';
        const claseValue = (row.clase || '').toUpperCase();
        const normalizedClase = claseValue.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        badge.textContent = claseValue;
        if (normalizedClase === 'PENDIENTE') {
          badge.dataset.variant = 'pending';
        } else if (normalizedClase === 'REPO' || normalizedClase === 'REPOSICION') {
          badge.dataset.variant = 'repo';
        }
        claseTd.appendChild(badge);
      } else {
        const input = document.createElement('input');
        input.className = 'weekly-cell-input';
        input.value = row.clase || '';
        input.dataset.k = 'clase';
        input.addEventListener('input', (e) => {
          rows[idx].clase = e.target.value;
        });
        claseTd.appendChild(input);
      }
      tr.appendChild(claseTd);

      const detallesTd = document.createElement('td');
      detallesTd.className = 'weekly-cell weekly-cell-detalles';
      if (disableStruct) {
        detallesTd.innerHTML = `
          <div class="weekly-detail-line">
            <span class="weekly-detail-label">ART:</span>
            <span class="maybe-link" data-which="articulo">${esc(row.articulo || '')}</span>
            <span class="weekly-detail-sep">·</span>
            <span class="weekly-detail-label">Corte:</span>
            <span class="maybe-link" data-which="corte">${esc(row.corte || '')}</span>
          </div>`;
      } else {
        const artInput = document.createElement('input');
        artInput.className = 'weekly-cell-input';
        artInput.value = row.articulo || '';
        artInput.dataset.k = 'articulo';
        artInput.addEventListener('input', (e) => {
          rows[idx].articulo = e.target.value;
        });
        const corteInput = document.createElement('input');
        corteInput.className = 'weekly-cell-input';
        corteInput.value = row.corte || '';
        corteInput.dataset.k = 'corte';
        corteInput.addEventListener('input', (e) => {
          rows[idx].corte = e.target.value;
        });
        const wrap = document.createElement('div');
        wrap.className = 'weekly-detail-edit';
        const labelArt = document.createElement('label'); labelArt.textContent = 'ART';
        const labelCorte = document.createElement('label'); labelCorte.textContent = 'Corte';
        const groupArt = document.createElement('div'); groupArt.append(labelArt, artInput);
        const groupCorte = document.createElement('div'); groupCorte.append(labelCorte, corteInput);
        wrap.append(groupArt, groupCorte);
        detallesTd.appendChild(wrap);
      }
      tr.appendChild(detallesTd);

      tr.appendChild(createStructCell({ tr, rows, rowIndex: idx, key: 'piso', value: row.piso, disableStruct, mayLink: false }));

      const isLocalView = view === 'local';
      const assignKey = isLocalView ? 'local' : 'online';
      const assignTd = createSelectCell({
        rows,
        rowIndex: idx,
        key: assignKey,
        options: isLocalView ? LOCAL_OPTS : ONLINE_OPTS,
        value: row[assignKey] || '',
        disableMeta
      });
      tr.appendChild(assignTd);

      const repoTd = createRepoCell({ rows, rowIndex: idx, value: row.repo, disableMeta });
      tr.appendChild(repoTd);
    } else {
      tr.appendChild(createStructCell({ tr, rows, rowIndex: idx, key: 'dia', value: row.dia, disableStruct, mayLink: false }));
      tr.appendChild(createStructCell({ tr, rows, rowIndex: idx, key: 'articulo', value: row.articulo, disableStruct, mayLink: true }));
      tr.appendChild(createStructCell({ tr, rows, rowIndex: idx, key: 'corte', value: row.corte, disableStruct, mayLink: true }));
      tr.appendChild(createStructCell({ tr, rows, rowIndex: idx, key: 'nombre', value: row.nombre, disableStruct, mayLink: true }));
      tr.appendChild(createStructCell({ tr, rows, rowIndex: idx, key: 'clase', value: row.clase, disableStruct, mayLink: false }));
      tr.appendChild(createStructCell({ tr, rows, rowIndex: idx, key: 'piso', value: row.piso, disableStruct, mayLink: false }));
      tr.appendChild(createSelectCell({ rows, rowIndex: idx, key: 'local', options: LOCAL_OPTS, value: row.local || '', disableMeta }));
      tr.appendChild(createSelectCell({ rows, rowIndex: idx, key: 'online', options: ONLINE_OPTS, value: row.online || '', disableMeta }));
      tr.appendChild(createRepoCell({ rows, rowIndex: idx, value: row.repo, disableMeta }));
    }

    tbody.appendChild(tr);

    if (state.saved.batchId && !state.editing) lookupAndDecorate(tr, row);
  });

  table.appendChild(tbody);
  return table;
}

function renderResult() {
  if (!state.ready) return;
  const wrap = E('weeklyResult');
  if (!wrap) return;
  const wrapper = document.querySelector('.weekly-wrapper');
  if (wrapper && wrapper.dataset.loading === 'true') {
    wrapper.dataset.loading = 'false';
    wrapper.style.display = '';
  }

  if (state.saved.batchId) {
    const savedRowsCount = state.saved.rows.length;
    const totalSuffix = savedRowsCount
      ? ` · ${savedRowsCount} artículo${savedRowsCount === 1 ? '' : 's'}`
      : ' · Lista sin artículos';
    const rangeLabel = state.saved.range ? `CRONOGRAMA ${esc(state.saved.range)}` : 'Sin rango definido';
    const actionsMarkup = state.editing
      ? `
          <div class="weekly-saved-actions">
            <button id="weeklyCancelEdits" type="button" class="weekly-btn weekly-btn-neutral">
              <svg class="w-5 h-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
              Cancelar edición
            </button>
            <button id="weeklyCommitEdits" type="button" class="weekly-btn weekly-btn-primary">
              <svg class="w-5 h-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5"/></svg>
              Guardar cambios
            </button>
          </div>`
      : `
          <div class="weekly-saved-actions">
            <button id="weeklyEnterEdit" type="button" class="weekly-btn weekly-btn-neutral">
              <svg class="w-5 h-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10"/></svg>
              Modo edición
            </button>
            <button id="weeklyRemoveSaved" type="button" class="weekly-btn weekly-btn-danger">
              <svg class="w-5 h-5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm4 0a1 1 0 012 0v6a1 1 0 11-2 0V8z" clip-rule="evenodd"/></svg>
              Borrar lista
            </button>
          </div>`;
    wrap.innerHTML = `
      <div class="weekly-saved">
        <div class="weekly-saved-head">
          <div>
            <h2 class="weekly-saved-title">Lista semanal</h2>
            <p class="weekly-saved-sub">Viendo: <span>${rangeLabel}</span>${totalSuffix}</p>
          </div>
          <div class="weekly-saved-controls">
            ${actionsMarkup}
            <div class="weekly-saved-toggle">
              <button id="weeklyViewLocal" type="button" class="weekly-toggle ${state.view === 'local' ? 'is-active' : ''}">Local</button>
              <button id="weeklyViewOnline" type="button" class="weekly-toggle ${state.view === 'online' ? 'is-active' : ''}">Online</button>
            </div>
          </div>
        </div>
        <div class="weekly-saved-body" data-mount="table"></div>
      </div>`;

    const tableMount = wrap.querySelector('[data-mount="table"]');
    const table = buildTable(state.saved.rows, {
      disableStruct: !state.editing,
      disableMeta: state.editing,
      mode: 'saved',
      view: state.view
    });
    if (table) tableMount.appendChild(table); else tableMount.innerHTML = '<p class="weekly-empty-message">La lista está vacía.</p>';

    const btnLocal = E('weeklyViewLocal');
    const btnOnline = E('weeklyViewOnline');
    if (btnLocal) btnLocal.addEventListener('click', () => {
      state.view = 'local';
      renderResult();
    });
    if (btnOnline) btnOnline.addEventListener('click', () => {
      state.view = 'online';
      renderResult();
    });
    const btnEnterEdit = E('weeklyEnterEdit');
    if (btnEnterEdit) btnEnterEdit.addEventListener('click', enterEditMode);
    const btnRemoveSaved = E('weeklyRemoveSaved');
    if (btnRemoveSaved) btnRemoveSaved.addEventListener('click', () => { void deleteSavedList(); });
    const btnCancelInline = E('weeklyCancelEdits');
    if (btnCancelInline) btnCancelInline.addEventListener('click', cancelEditMode);
    const btnCommitInline = E('weeklyCommitEdits');
    if (btnCommitInline) btnCommitInline.addEventListener('click', () => { void saveEdits(); });
  } else if (state.parsed.rows.length) {
    wrap.innerHTML = `
      <div class="weekly-preview">
        <div class="weekly-preview-head">
          <div>
            <h2 class="weekly-preview-title">${state.parsed.range ? `CRONOGRAMA ${esc(state.parsed.range)}` : 'Lista reconocida'}</h2>
            <p class="weekly-preview-sub">${state.parsed.rows.length} artículo${state.parsed.rows.length === 1 ? '' : 's'} reconocido${state.parsed.rows.length === 1 ? '' : 's'}. Revisá y asigná destinos antes de confirmar.</p>
          </div>
          <button id="btnPreviewEditText" type="button" class="weekly-btn weekly-btn-neutral">
            <svg class="w-5 h-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10"/></svg>
            Volver a editar texto
          </button>
        </div>
        <div class="weekly-preview-body" data-mount="table"></div>
        <div class="weekly-preview-actions">
          <button id="btnPreviewSave" type="button" class="weekly-btn weekly-btn-primary">Confirmar y guardar lista</button>
        </div>
      </div>`;

    const tableMount = wrap.querySelector('[data-mount="table"]');
    const table = buildTable(state.parsed.rows, { disableStruct: true, disableMeta: false, mode: 'preview' });
    if (table) tableMount.appendChild(table);

    const btnPreviewEdit = E('btnPreviewEditText');
    if (btnPreviewEdit) btnPreviewEdit.addEventListener('click', () => {
      state.parsed.rows = [];
      state.parsed.range = state.parsed.range; // keep range text
      setToolbarVisibility({ saved: false });
      renderResult();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    const btnPreviewSave = E('btnPreviewSave');
    if (btnPreviewSave) btnPreviewSave.addEventListener('click', () => {
      const btnSave = E('btnSave');
      if (btnSave) btnSave.click();
    });
  } else {
    wrap.innerHTML = `
      <div class="weekly-empty-card">
        <svg class="weekly-empty-icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M11.35 3.836c-.065.21-.1.433-.1.664 0 .414.158.79.44 1.083.281.293.668.44 1.083.44.231 0 .454-.035.664-.1l1.453.97.02.012c.18.104.37.186.568.246.208.062.427.094.654.094a2.998 2.998 0 002.92-2.316l.004-.01a5.32 5.32 0 00-1.042-5.45l-.013-.013-.012-.012a3.012 3.012 0 00-4.43-1.031l-.012.008-.97 1.453z" /><path stroke-linecap="round" stroke-linejoin="round" d="M3 14.25c0-3.32 2.69-6 6-6s6 2.68 6 6c0 2.44-1.45 4.54-3.5 5.46l-1.07-1.78a4.5 4.5 0 001.57-3.68c0-2.48-2.02-4.5-4.5-4.5s-4.5 2.02-4.5 4.5c0 1.54.78 2.9 1.99 3.78L5.5 19.71A5.972 5.972 0 013 14.25z"/></svg>
        <h3 class="weekly-empty-title">Listo para procesar</h3>
      <p class="weekly-empty-sub">Pegá el texto de la lista y hacé clic en "Procesar texto" para ver los resultados aquí.</p>
      </div>`;
  }

  const errorsBoxEl = E('errorsBox');
  if (errorsBoxEl) errorsBoxEl.style.display = errorsBoxEl.innerHTML.trim() ? '' : 'none';
}

function setToolbarVisibility({ saved }) {
  const showTextArea = !saved && state.parsed.rows.length === 0;
  const showRangeRow = (!saved && state.parsed.rows.length === 0) || (saved && state.editing);

  const rangeRow = E('rangeInputRow');
  if (rangeRow) rangeRow.style.display = showRangeRow ? '' : 'none';

  ['helpText', 'textareaRow', 'processRow'].forEach((id) => {
    const el = E(id);
    if (!el) return;
    el.style.display = showTextArea ? '' : 'none';
  });

  E('btnSave').style.display = saved ? 'none' : '';
  E('btnDelete').style.display = saved ? '' : 'none';
  E('btnEdit').style.display = saved ? '' : 'none';
  E('btnSaveEdits').style.display = (saved && state.editing) ? '' : 'none';
  E('btnCancelEdits').style.display = (saved && state.editing) ? '' : 'none';

  const isResultOnly = saved && !state.editing && state.parsed.rows.length === 0;
  const shouldShowInputBlock = !saved || state.editing || (state.parsed.rows.length > 0);
  const card = document.querySelector('.weekly-card');
  const heading = document.querySelector('.weekly-heading');
  const sectionTitle = document.querySelector('.weekly-section-title');
  const wrapper = document.querySelector('.weekly-wrapper');

  if (card) card.style.display = shouldShowInputBlock ? '' : 'none';
  if (heading) heading.style.display = shouldShowInputBlock ? '' : 'none';
  if (sectionTitle) sectionTitle.style.display = shouldShowInputBlock ? '' : 'none';
  if (wrapper) wrapper.classList.toggle('is-result-only', isResultOnly);
}

function renderSavedOrParsed() {
  renderResult();
}

function enterEditMode() {
  ensureReady();
  state.editing = true;
  setToolbarVisibility({ saved: true });
  renderResult();
}

function cancelEditMode() {
  ensureReady();
  state.editing = false;
  setToolbarVisibility({ saved: true });
  renderResult();
}

async function saveEdits() {
  ensureReady();
  const rows = state.saved.rows;
  const dups = duplicates(rows);
  if (dups.length) {
    alert('Hay duplicados. Corrige antes de guardar.');
    return;
  }
  const rangeInput = E('rangeInput');
  const nextRange = rangeInput ? (rangeInput.value.trim() || state.saved.range) : state.saved.range;
  const res = await fetch(`/api/weekly/${encodeURIComponent(state.saved.batchId)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ range: nextRange, rows })
  });
  const data = await res.json();
  if (!res.ok) {
    alert(data?.error || 'No se pudo actualizar');
    return;
  }
  state.saved.range = nextRange;
  state.editing = false;
  setToolbarVisibility({ saved: true });
  renderResult();
}

async function deleteSavedList() {
  ensureReady();
  if (!state.saved.batchId) return;
  if (!confirm('Esto borrará la lista semanal guardada.')) return;
  const res = await fetch(`/api/weekly/${encodeURIComponent(state.saved.batchId)}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) {
    alert(data?.error || 'No se pudo borrar');
    return;
  }
  state.saved = { batchId: null, range: '', rows: [] };
  state.parsed = { range: '', rows: [] };
  state.editing = false;
  state.view = 'local';
  setToolbarVisibility({ saved: false });
  renderResult();
}

// ----------------- EVENTOS -----------------
E('btnProcess').addEventListener('click', () => {
  ensureReady();
  const out = parseBlock(E('rawText').value, E('rangeInput').value);
  if (out.errors.length) {
    E('errorsBox').innerHTML = `<div class="wk-err"><strong>Revisá estas líneas (${out.errors.length}):</strong><br>${
      out.errors.map(e => `L${e.line}: ${esc(e.text)}`).join('<br>')
    }</div>`;
  } else {
    E('errorsBox').innerHTML = `<div class="wk-ok">Texto reconocido correctamente.</div>`;
  }
  state.parsed = { range: out.range, rows: out.rows };
  state.editing = false;
  setToolbarVisibility({ saved: false });
  renderResult();
});

E('btnSave').addEventListener('click', async () => {
  ensureReady();
  const rows = state.parsed.rows || [];
  if (!rows.length) return alert('No hay filas para guardar.');
  const dups = duplicates(rows);
  if (dups.length) {
    E('errorsBox').innerHTML = `<div class="wk-err"><strong>Hay duplicados, corrige antes de guardar.</strong></div>`;
    return;
  }
  const res = await fetch('/api/weekly', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ range: state.parsed.range, rows })
  });
  const data = await res.json();
  if (!res.ok) { alert(data?.error || 'No se pudo guardar'); return; }

  state.saved = {
    batchId: data.batchId,
    range: state.parsed.range,
    rows: JSON.parse(JSON.stringify(rows))
  };
  state.parsed = { range: '', rows: [] };
  state.editing = false;
  state.view = 'local';
  E('rangeInput').value = state.saved.range;
  E('rawText').value = '';
  E('errorsBox').innerHTML = '';
  setToolbarVisibility({ saved: true });
  renderResult();
});

E('btnEdit').addEventListener('click', enterEditMode);

E('btnCancelEdits').addEventListener('click', cancelEditMode);

E('btnSaveEdits').addEventListener('click', () => { void saveEdits(); });

E('btnDelete').addEventListener('click', () => { void deleteSavedList(); });

function duplicates(rows) {
  const seen = new Map(); const dups = [];
  rows.forEach(r => {
    const k = normKey(r.articulo, r.corte, r.nombre);
    if (seen.has(k)) dups.push([seen.get(k), r]); else seen.set(k, r);
  });
  return dups;
}

function queueAutosave() {
  clearTimeout(state.autosaveTimer);
  state.autosaveTimer = setTimeout(async () => {
    if (!state.saved.batchId) return;
    try {
      const res = await fetch(`/api/weekly/${encodeURIComponent(state.saved.batchId)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rows: state.saved.rows, range: state.saved.range })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        console.error('Autosave error', data);
      }
    } catch (e) {
      console.error('Autosave error', e);
    }
  }, 600);
}

async function lookupAndDecorate(tr, row) {
  const q = new URLSearchParams({
    articulo: row.articulo || '',
    corte: row.corte || '',
    nombre: row.nombre || ''
  });
  try {
    const res = await fetch(`/api/items/lookup?${q.toString()}`);
    const data = await res.json();
    if (data?.found && data?.id) {
      ['articulo', 'corte', 'nombre'].forEach(which => {
        tr.querySelectorAll(`.maybe-link[data-which="${which}"]`).forEach(wrap => {
          const value = row[which] || which.toUpperCase();
          wrap.innerHTML = '';
          const link = document.createElement('a');
          link.textContent = value;
          link.href = '#';
          link.className = 'weekly-link';
          link.addEventListener('click', (ev) => {
            ev.preventDefault();
            openItemModal(data.id);
          });
          wrap.appendChild(link);
        });
      });
    }
  } catch (err) {
    console.error('lookup error', err);
  }
}

async function openItemModal(itemId) {
  const res = await fetch(`/api/items/${itemId}`);
  const data = await res.json();
  if (!res.ok) {
    alert(data?.error || 'No se pudo cargar el artículo');
    return;
  }

  const item = data?.item || {};
  const quantities = data?.quantities || {};
  const sizes = Array.isArray(item?.sizes) ? item.sizes : [];
  const colors = Array.isArray(item?.colours || item?.colors) ? (item.colours || item.colors) : [];

  const normalizedLabel = String(item.label || item.sector || '').trim().toUpperCase();
  const labelBadge = (() => {
    if (!normalizedLabel) return '';
    const base = 'inline-flex items-center justify-center px-2 py-1 text-[11px] font-bold tracking-wide uppercase rounded-md shadow-sm';
    let tone = 'bg-slate-800 text-slate-100';
    if (normalizedLabel === 'STOCK') tone = 'bg-blue-600 text-white';
    else if (normalizedLabel === 'NUEVO') tone = 'bg-teal-500 text-white';
    else if (normalizedLabel === 'REPOSICION' || normalizedLabel === 'REPOSICIÓN') tone = 'bg-amber-500 text-white';
    return `<span class="${base} ${tone}">${esc(normalizedLabel)}</span>`;
  })();

  const totals = { local: 0, online: 0 };
  colors.forEach((colour) => {
    sizes.forEach((sz) => {
      totals.local += +(quantities?.[colour]?.[sz]?.local || 0);
      totals.online += +(quantities?.[colour]?.[sz]?.online || 0);
    });
  });

  const isDarkMode = document.documentElement.classList.contains('dark');
  const captionTone = isDarkMode ? 'text-slate-400' : 'text-slate-500';

  const summaryBlock = (value, caption, accentClass) => `
    <div class="text-right min-w-[120px]">
      <p class="text-4xl font-bold ${accentClass}">${fmtInt(value)}</p>
      <p class="mt-1 text-xs font-semibold uppercase tracking-wider ${captionTone}">${caption}</p>
    </div>
  `;

  const tableSection = (sideLabel, sideKey) => {
    const totalsBySize = Object.fromEntries(sizes.map(sz => [sz, 0]));
    let grandTotal = 0;
    const emptyState = !colors.length || !sizes.length;

    const tableTheme = isDarkMode
      ? {
          containerClass: 'overflow-hidden rounded-3xl border border-slate-700/80 bg-slate-900/80 shadow-lg shadow-black/40',
          tableClass: 'w-full text-sm',
          headerBgClass: 'bg-slate-50 dark:bg-slate-900/40',
          headerColourClass: 'px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider',
          headerSizeClass: 'px-2 py-3 text-center text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider',
          headerTotalClass: 'px-4 py-3 text-center text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider',
          bodyDivideClass: 'divide-y divide-slate-200 dark:divide-slate-700',
          colourCellWrapperClass: 'px-4 py-3 font-medium text-slate-800 dark:text-slate-100',
          bodyCellClass: 'px-2 py-2 text-center text-sm font-semibold text-slate-700 dark:text-slate-100',
          rowTotalClass: 'px-4 py-3 text-center text-sm font-extrabold text-slate-800 dark:text-slate-100',
          colTotalClass: 'px-2 py-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400',
          totalsLabelClass: 'px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400',
          grandTotalClass: 'px-4 py-3 text-center text-sm font-extrabold text-slate-900 dark:text-slate-100',
          emptyStateClass: 'px-6 py-10 text-center text-sm font-medium text-slate-500 dark:text-slate-400',
          footerBgClass: 'bg-slate-50 dark:bg-slate-900/40',
          summaryTotalNumberClass: 'text-slate-100'
        }
      : {
          containerClass: 'overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-blue-100/40',
          tableClass: 'w-full text-sm text-left',
          headerBgClass: 'bg-slate-50',
          headerColourClass: 'px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase tracking-wider',
          headerSizeClass: 'px-2 py-3 text-center text-xs font-semibold text-slate-600 uppercase tracking-wider',
          headerTotalClass: 'px-4 py-3 text-center text-xs font-semibold text-slate-600 uppercase tracking-wider',
          bodyDivideClass: 'divide-y divide-slate-200',
          colourCellWrapperClass: 'px-4 py-3 font-medium text-slate-900',
          bodyCellClass: 'px-2 py-2 text-center text-sm font-semibold text-slate-900',
          rowTotalClass: 'px-4 py-3 text-center text-sm font-extrabold text-slate-900',
          colTotalClass: 'px-2 py-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-700',
          totalsLabelClass: 'px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-600',
          grandTotalClass: 'px-4 py-3 text-center text-sm font-extrabold text-slate-900',
          emptyStateClass: 'px-6 py-10 text-center text-sm font-medium text-slate-600',
          footerBgClass: 'bg-slate-50',
          summaryTotalNumberClass: 'text-slate-900'
        };

    const buildColourCell = (colour, swatchStyle) => {
      const safe = esc(colour);
      if (isDarkMode) {
        return `<div class="flex items-center gap-3"><span class="detail-colour-swatch" style="${swatchStyle}"></span><span class="text-sm font-semibold text-slate-700 dark:text-slate-200">${safe}</span></div>`;
      }
      return `<div class="flex items-center gap-3"><div class="w-5 h-5 rounded-md border border-black/10" style="${swatchStyle}"></div><span class="text-sm font-semibold text-slate-900">${safe}</span></div>`;
    };

    let rowsHtml = '';
    if (!emptyState) {
      colors.forEach((colour) => {
        const swatchStyle = esc(buildColourSwatchStyle(colour));
        let rowTotal = 0;
        const bodyCells = sizes.map((sz) => {
          const val = +(quantities?.[colour]?.[sz]?.[sideKey] || 0);
          rowTotal += val;
          totalsBySize[sz] = (totalsBySize[sz] || 0) + val;
          return `<td class="${tableTheme.bodyCellClass}">${fmtInt(val)}</td>`;
        }).join('');
        grandTotal += rowTotal;
        rowsHtml += `
          <tr>
            <td class="${tableTheme.colourCellWrapperClass}">
              ${buildColourCell(colour, swatchStyle)}
            </td>
            ${bodyCells}
            <td class="${tableTheme.rowTotalClass}">${fmtInt(rowTotal)}</td>
          </tr>`;
      });
    }

    const totalsRow = sizes.map((sz) => `
      <th scope="col" class="${tableTheme.colTotalClass}">${fmtInt(totalsBySize[sz] || 0)}</th>
    `).join('');

    const headingClass = isDarkMode ? 'text-slate-500 dark:text-slate-400' : 'text-slate-500';
    const summaryTextClass = isDarkMode ? 'text-slate-600 dark:text-slate-300' : 'text-slate-600';

    return `
      <section class="table-section space-y-3" data-side="${sideKey}">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h3 class="text-sm font-semibold uppercase tracking-wider ${headingClass}">${esc(sideLabel)}</h3>
          <span class="text-sm font-semibold ${summaryTextClass}">Total ${esc(sideLabel)}: <span class="text-base font-bold ${tableTheme.summaryTotalNumberClass}">${fmtInt(grandTotal)}</span></span>
        </div>
        <div class="${tableTheme.containerClass}">
          ${emptyState ? `
            <div class="${tableTheme.emptyStateClass}">Sin talles o colores configurados.</div>
          ` : `
          <table class="${tableTheme.tableClass}">
            <thead class="${tableTheme.headerBgClass}">
              <tr>
                <th class="${tableTheme.headerColourClass}">Color</th>
                ${sizes.map(s => `<th class="${tableTheme.headerSizeClass}">${esc(s)}</th>`).join('')}
                <th class="${tableTheme.headerTotalClass}">Total</th>
              </tr>
            </thead>
            <tbody class="${tableTheme.bodyDivideClass}">
              ${rowsHtml}
            </tbody>
            <tfoot class="${tableTheme.footerBgClass}">
              <tr>
                <th scope="row" class="${tableTheme.totalsLabelClass}">Total</th>
                ${totalsRow}
                <th class="${tableTheme.grandTotalClass}">${fmtInt(grandTotal)}</th>
              </tr>
            </tfoot>
          </table>
          `}
        </div>
      </section>
    `;
  };

  const localSection = tableSection('Stock Local', 'local');
  const onlineSection = tableSection('Stock Online', 'online');
  const surtidosLocal = +(item?.surtidos_local || 0);
  const totalGeneral = totals.local + totals.online;

  const codeChipDark = item.code ? `<span class="px-3 py-1 font-semibold text-slate-600 dark:text-slate-300 bg-white border border-slate-200 rounded-lg shadow-sm dark:bg-slate-900/60 dark:border-slate-700">ART: <span class="font-mono font-bold text-slate-800 dark:text-slate-100">${esc(item.code)}</span></span>` : '';
  const corteChipDark = item.corte ? `<span class="px-3 py-1 font-semibold text-slate-600 dark:text-slate-300 bg-white border border-slate-200 rounded-lg shadow-sm dark:bg-slate-900/60 dark:border-slate-700">Corte: <span class="font-mono font-bold text-slate-800 dark:text-slate-100">${esc(item.corte)}</span></span>` : '';
  const codeChipLight = item.code ? `<span class="px-3 py-1 font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded-lg shadow-sm">ART: <span class="font-mono font-bold text-slate-800">${esc(item.code)}</span></span>` : '';
  const corteChipLight = item.corte ? `<span class="px-3 py-1 font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded-lg shadow-sm">Corte: <span class="font-mono font-bold text-slate-800">${esc(item.corte)}</span></span>` : '';

  const summaryCardLight = (value, caption) => `
    <div class="bg-white p-6 rounded-2xl shadow-md border border-slate-200 text-center">
      <p class="text-sm font-medium text-slate-500 mb-1">${caption}</p>
      <p class="text-5xl font-bold text-slate-900">${fmtInt(value)}</p>
    </div>
  `;

  const lightMarkup = `
    <div class="detail-modal-wrapper detail-modal-wrapper--light">
      <div class="detail-modal-card max-w-5xl w-full">
        <div class="bg-white rounded-[30px] shadow-2xl shadow-blue-100/60 border border-slate-200 overflow-hidden">
          <header class="px-8 py-6 border-b border-slate-200 bg-white flex flex-wrap items-start justify-between gap-4">
            <div class="space-y-2 min-w-[220px]">
              <div class="flex flex-wrap items-center gap-3">
                <h2 class="text-2xl font-bold text-slate-900">${esc(item.name || 'Artículo sin nombre')}</h2>
                ${labelBadge}
              </div>
              <div class="flex flex-wrap items-center gap-3 text-sm">
                ${codeChipLight}
                ${corteChipLight}
              </div>
            </div>
            <div class="flex flex-col items-end gap-3">
              <div class="grid grid-cols-2 gap-6 text-right">
                <div>
                  <p class="text-xs font-semibold uppercase tracking-wider text-slate-500">Stock Local</p>
                  <p class="text-4xl font-bold text-blue-600">${fmtInt(totals.local)}</p>
                </div>
                <div>
                  <p class="text-xs font-semibold uppercase tracking-wider text-slate-500">Stock Online</p>
                  <p class="text-4xl font-bold text-violet-500">${fmtInt(totals.online)}</p>
                </div>
              </div>
              <button class="detail-modal-close shrink-0 p-2 rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-600 transition" id="m-close-icon" aria-label="Cerrar detalle">
                <svg class="w-6 h-6" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
          </header>
          <main class="px-8 py-8 bg-blue-50 space-y-8">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-6">
              ${summaryCardLight(totals.local, 'Stock Local')}
              ${summaryCardLight(totals.online, 'Stock Online')}
              ${summaryCardLight(totalGeneral, 'Stock Total')}
            </div>
            <div class="grid gap-8 lg:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)]">
              <div class="space-y-8">
                ${localSection}
                ${onlineSection}
              </div>
              <aside class="space-y-6">
                <div class="bg-white border border-slate-200 rounded-2xl p-6 shadow-md">
                  <h3 class="text-sm font-semibold text-slate-500 mb-3 uppercase tracking-wider">Stock Surtido</h3>
                  <p class="font-medium text-slate-700 mb-2">Cantidad disponible (Local)</p>
                  <span class="inline-flex items-center justify-center rounded-lg bg-white border border-slate-200 px-4 py-2 text-2xl font-bold text-slate-900">${fmtInt(surtidosLocal)}</span>
                </div>
              </aside>
            </div>
          </main>
          <footer class="bg-slate-50 px-8 py-5 flex justify-end border-t border-slate-200">
            <button class="history-detail-close px-5 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg shadow-sm hover:bg-slate-100 transition" id="m-close">Cerrar</button>
          </footer>
        </div>
      </div>
    </div>
  `;

  const localAccent = isDarkMode
    ? (totals.local ? 'text-blue-400' : 'text-slate-600')
    : (totals.local ? 'text-blue-600' : 'text-slate-500');
  const onlineAccent = isDarkMode
    ? (totals.online ? 'text-violet-300' : 'text-slate-600')
    : (totals.online ? 'text-violet-500' : 'text-slate-500');

  const darkMarkup = `
    <div class="detail-modal-wrapper">
      <div class="detail-modal-card bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-white/60 dark:border-slate-700 rounded-3xl shadow-2xl shadow-blue-100/40 dark:shadow-black/40 max-w-5xl mx-auto">
        <div class="flex flex-wrap items-start justify-between gap-4 px-6 py-6 border-b border-slate-200/90 dark:border-slate-700/80 rounded-t-3xl bg-slate-50/80 dark:bg-slate-800/60">
          <div class="space-y-2 min-w-[220px]">
            <div class="flex flex-wrap items-center gap-3">
              <h2 class="text-2xl font-bold text-slate-900 dark:text-slate-100">${esc(item.name || 'Artículo sin nombre')}</h2>
              ${labelBadge}
            </div>
            <div class="flex flex-wrap items-center gap-3 text-sm">
              ${codeChipDark}
              ${corteChipDark}
            </div>
          </div>
          <div class="flex items-center gap-6">
            ${summaryBlock(totals.local, 'En Local', localAccent)}
            <div class="hidden sm:block h-14 w-px bg-slate-200 dark:bg-slate-700"></div>
            ${summaryBlock(totals.online, 'En Online', onlineAccent)}
          </div>
          <button class="detail-modal-close shrink-0 p-2 rounded-full text-slate-500 hover:text-slate-700 hover:bg-white dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-700" id="m-close-icon" aria-label="Cerrar detalle">
            <svg class="w-5 h-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <div class="px-6 py-8 space-y-8">
          <div class="grid gap-8 lg:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)]">
            <div class="space-y-8">
              ${localSection}
              ${onlineSection}
            </div>
            <aside class="space-y-4">
              <div class="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 p-5">
                <h3 class="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">Stock Surtido</h3>
                <div class="flex items-center justify-between gap-4">
                  <p class="text-sm font-semibold text-slate-700 dark:text-slate-200">Cantidad disponible (Local)</p>
                  <span class="inline-flex items-center justify-center rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 px-3 py-2 text-base font-bold text-slate-900 dark:text-slate-100">${fmtInt(surtidosLocal)}</span>
                </div>
              </div>
            </aside>
          </div>
        </div>

        <div class="px-6 py-5 flex justify-end border-t border-slate-200/90 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/60 rounded-b-3xl">
          <button class="history-detail-close px-5 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 bg-white/90 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-600 rounded-xl shadow-sm hover:bg-slate-100 dark:hover:bg-slate-800 transition" id="m-close">Cerrar</button>
        </div>
      </div>
    </div>
  `;

  const markup = isDarkMode ? darkMarkup : lightMarkup;

  E('modalBody').innerHTML = markup;
  E('modalBody').classList.toggle('light-article-detail', !isDarkMode);

  E('modal').classList.remove('hidden');
  const closeBtn = document.getElementById('m-close');
  if (closeBtn) closeBtn.onclick = () => E('modal').classList.add('hidden');
  const closeIcon = document.getElementById('m-close-icon');
  if (closeIcon) closeIcon.onclick = () => E('modal').classList.add('hidden');
}


(async function init() {
  try {
    const res = await fetch('/api/weekly');
    const data = await res.json();
    if (data?.batch && data?.rows) {
      state.saved = {
        batchId: data.batch.id,
        range: data.batch.range_title || '',
        rows: data.rows.map(r => ({
          dia: r.dia,
          articulo: r.articulo,
          corte: r.corte,
          nombre: r.nombre,
          clase: r.clase,
          piso: r.piso,
          local: r.local,
          online: r.online,
          repo: !!r.repo
        }))
      };
      setToolbarVisibility({ saved: true });
    } else {
      setToolbarVisibility({ saved: false });
    }
  } catch {
    setToolbarVisibility({ saved: false });
  }
  state.ready = true;
  renderResult();

  const modal = document.getElementById('modal');
  if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });
})();

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
