/* =========================================================
 *  Inventario Páez — app.js (completo)
 *  - Dashboard (lista + KPIs)
 *  - Detalle editable (local/online + surtidos)
 *  - Overlay de Retiro (oculta el detalle detrás)
 *  - Historial (paginado, ver y eliminar)
 * ======================================================= */

/* ------------------ Utilidades ------------------ */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, m => (
  { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]
));

const fmtInt = (n) => Number.isFinite(+n) ? (+n).toLocaleString('es-AR') : '0';
const byId = (id) => document.getElementById(id);

const ColourUtils = (typeof window !== 'undefined' ? window.ColourUtils : globalThis.ColourUtils) || {};
const buildColourSwatchStyle = ColourUtils.buildColourSwatchStyle || ((raw) => {
  const value = String(raw ?? '').trim();
  if (!value) return 'background-color: #E2E8F0;';
  if (/^#(?:[0-9a-f]{3,8})$/i.test(value)) return `background-color: ${value.toUpperCase()};`;
  return 'background-color: #CBD5F5;';
});

// Toasts y confirm internos (evita alert/confirm nativos)
function showToast(msg, type = 'info') {
  let host = document.getElementById('toast-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toast-host';
    host.style.position = 'fixed';
    host.style.left = '50%';
    host.style.bottom = '18px';
    host.style.transform = 'translateX(-50%)';
    host.style.zIndex = '3000';
    host.style.display = 'flex';
    host.style.gap = '8px';
    host.style.flexDirection = 'column';
    host.style.alignItems = 'center';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = String(msg || '');
  el.style.background = type==='error' ? '#ef4444' : (type==='success' ? '#16a34a' : '#0ea5e9');
  el.style.color = '#fff';
  el.style.padding = '10px 14px';
  el.style.borderRadius = '10px';
  el.style.fontWeight = '800';
  el.style.boxShadow = '0 6px 16px rgba(0,0,0,.25)';
  host.appendChild(el);
  setTimeout(()=>{ el.style.opacity='0'; el.style.transition='opacity .25s'; }, 2200);
  setTimeout(()=>{ el.remove(); }, 2500);
}

function showConfirm(message, onYes) {
  const overlay = document.createElement('div');
  Object.assign(overlay.style, { position:'fixed', inset:'0', background:'rgba(0,0,0,.35)', zIndex:2500, display:'flex', alignItems:'center', justifyContent:'center' });
  const box = document.createElement('div');
  Object.assign(box.style, { background:'#fff', color:'#0f172a', padding:'14px', borderRadius:'10px', width:'min(420px, 92vw)', boxShadow:'0 10px 24px rgba(0,0,0,.25)' });
  box.innerHTML = `<div style="font-weight:800; margin-bottom:.5rem;">${message}</div>
    <div style="display:flex; gap:.5rem; justify-content:flex-end;">
      <button id="cf-cancel" class="btn outline">Cancelar</button>
      <button id="cf-ok" class="btn danger">Confirmar</button>
    </div>`;
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  byId('cf-cancel').onclick = ()=> overlay.remove();
  byId('cf-ok').onclick = ()=>{ try{ onYes&&onYes(); } finally { overlay.remove(); } };
}

/* ------------------ Elementos DOM (ajusta IDs si hiciera falta) ------------------ */
const ELS = {
  itemsContainer: byId('itemsContainer'),    // contenedor de tarjetas/lista
  searchInput:    byId('searchInput'),       // input de búsqueda
  kpiTotalItems:  byId('kpi-total-items'),
  kpiTotalSide:   byId('kpi-total-side'),
  kpiRepoSide:    byId('kpi-repo-side'),
  kpiRetirados:   byId('kpi-retirados'),
  kpiCardStock:   document.getElementById('kpi-card-stock'),
  kpiCardRepo:    document.getElementById('kpi-card-repo'),
  kpiCardRet:     document.getElementById('kpi-card-retirados'),
  segLocal:       byId('seg-local'),
  segOnline:      byId('seg-online'),
  filterRepo:     byId('filter-repo'),

  // Modal genérico
  modal:          byId('modal'),
  modalBody:      byId('modalBody'),

  // Historial
  btnHistory:     byId('btn-history'),
  btnDashboard:   byId('btn-dashboard'),
  historyView:    byId('history-view'),
  historyList:    byId('history-list'),
  historyPager:   byId('history-pagination'),
  historyEmpty:   byId('history-empty'),
  historySummary: byId('history-summary'),
  historyDateBtn: document.querySelector('.history-date-btn'),
  historyDateLabel: document.querySelector('.history-date-label'),
  historyDateHelper: document.querySelector('.history-date-helper'),
  historyDatePicker: document.querySelector('.history-date-picker'),
  historyDateMenu: null,

  // Contenedor del dashboard (para ocultarlo cuando muestro historial)
  dashboardRoot:  document.querySelector('#dashboard-view') || document.querySelector('#main') || document.body,
};

/* ------------------ Estado ------------------ */
const STATE = {
  allItems: [],     // items del dashboard
  filtered: [],     // items filtrados por búsqueda
  currentItem: null, // item actualmente abierto en modal (detalle)
  currentSide: 'local', // 'local' | 'online'
  filterRepoOnly: false,
  sort: 'name',
  dir: 'asc',
  searchTerm: '',
  historySide: null,
  historyAbort: null,
  historySeq: 0,
  historyDateRange: 'all',
  historyDateFrom: null,
  historyDateTo: null,
  retirosCache: { local: null, online: null, ts: 0 },
  hydratedFromCache: false
};

function normalizeText(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

function compareStrings(a, b) {
  const aa = normalizeText(a);
  const bb = normalizeText(b);
  if (aa < bb) return -1;
  if (aa > bb) return 1;
  return 0;
}

function compareNumbers(a, b) {
  const aa = Number(a) || 0;
  const bb = Number(b) || 0;
  return aa - bb;
}

function compareDates(a, b) {
  const parse = (val) => {
    if (!val) return 0;
    const time = Date.parse(typeof val === 'string' ? val.replace(' ', 'T') : val);
    return Number.isFinite(time) ? time : 0;
  };
  return parse(a) - parse(b);
}

function buildItemComparator(sortKey, dir) {
  const direction = dir === 'desc' ? -1 : 1;
  return (a, b) => {
    let result = 0;
    switch (sortKey) {
      case 'code':
        result = compareStrings(a.code, b.code);
        break;
      case 'label':
        result = compareStrings(a.label, b.label);
        break;
      case 'local':
        result = compareNumbers(a.local_total ?? a.localTotal, b.local_total ?? b.localTotal);
        break;
      case 'online':
        result = compareNumbers(a.online_total ?? a.onlineTotal, b.online_total ?? b.onlineTotal);
        break;
      case 'total': {
        const totalA = (Number(a.local_total ?? a.localTotal ?? 0) + Number(a.online_total ?? a.onlineTotal ?? 0));
        const totalB = (Number(b.local_total ?? b.localTotal ?? 0) + Number(b.online_total ?? b.onlineTotal ?? 0));
        result = compareNumbers(totalA, totalB);
        break;
      }
      case 'created':
        result = compareDates(a.created_at ?? a.createdAt, b.created_at ?? b.createdAt);
        break;
      case 'name':
      default:
        result = compareStrings(a.name, b.name);
        break;
    }

    if (result === 0) {
      // fallback por nombre para mantener orden estable
      result = compareStrings(a.name, b.name);
    }
    return result * direction;
  };
}

function sortStateCollections() {
  if (!Array.isArray(STATE.allItems)) return;
  const comparator = buildItemComparator(STATE.sort, STATE.dir);
  STATE.allItems.sort(comparator);
  if (Array.isArray(STATE.filtered) && STATE.filtered !== STATE.allItems) {
    STATE.filtered.sort(comparator);
  }
}

function refreshFilteredAfterSort() {
  if (STATE.searchTerm) {
    applyFilter(STATE.searchTerm, { skipUpdateSearch: true });
  } else {
    STATE.filtered = Array.isArray(STATE.allItems) ? STATE.allItems.slice() : [];
    const comparator = buildItemComparator(STATE.sort, STATE.dir);
    STATE.filtered.sort(comparator);
    renderItems();
  }
}

/* =========================================================
 *                      DASHBOARD
 * ======================================================= */

async function loadDashboard(background = false) {
  const sort = STATE?.sort ?? 'createdAt';
  const dir  = STATE?.dir ?? 'desc';
  const url  = `/api/items?sort=${encodeURIComponent(sort)}&dir=${encodeURIComponent(dir)}`;
  try {
    const res = await fetch(url, { headers: { 'accept': 'application/json' } });
    const data = await res.json();
    STATE.allItems = Array.isArray(data?.items) ? data.items : [];
    STATE.filtered = STATE.allItems.slice();
    if (typeof sortStateCollections === 'function') sortStateCollections();
    try { sessionStorage.setItem('dashboard_cache_v1', JSON.stringify({ ts: Date.now(), items: STATE.allItems })); } catch {}
    if (typeof updateKPIs === 'function') updateKPIs();
    if (STATE.searchTerm) { if (typeof applyFilter === 'function') applyFilter(STATE.searchTerm); }
    else { if (typeof renderItems === 'function') renderItems(); }
    if (typeof renderItems === 'function') renderItems();
  } catch (e) {
    try { sessionStorage.removeItem('dashboard_cache_v1'); } catch {}
    if (typeof renderItems === 'function') renderItems();
  }
}

function renderItems() {
  if (!ELS.itemsContainer) return;
  // Aplico filtro por lado (opcional: solo con stock)
  const items = STATE.filtered.filter(it => {
    const local  = +(it.local_total  ?? it.localTotal  ?? it.local ?? 0);
    const online = +(it.online_total ?? it.onlineTotal ?? it.online ?? 0);
    const value  = STATE.currentSide === 'local' ? local : online;
    const passStock = true; // eliminamos el filtro "solo con stock"
    const lbl = String(it.label||'').toUpperCase();
    const passRepo = !STATE.filterRepoOnly || (lbl === 'REPOSICION' || lbl === 'STOCK');
    return passStock && passRepo;
  });

  const html = items.map((it, i) => {
    const id = it.id ?? it._id ?? it.item_id ?? it.itemId ?? it.codigo ?? it.code;
    const name  = it.name ?? '';
    const code  = it.code ?? it.codigo ?? '';
    const corte = it.corte ?? '';
    const label = String(it.label || '').toUpperCase();
    const local  = +(it.local_total  ?? it.localTotal  ?? it.local ?? 0);
    const online = +(it.online_total ?? it.onlineTotal ?? it.online ?? 0);
    const value  = STATE.currentSide === 'local' ? local : online;
    const sideName = STATE.currentSide === 'local' ? 'Local' : 'Online';

    const displayLabel = esc(label || '-');
    const labelCls = (() => {
      switch (label) {
        case 'REPOSICION': return 'label-badge label-badge-repo';
        case 'STOCK':      return 'label-badge label-badge-stock';
        case 'NUEVO':      return 'label-badge label-badge-new';
        case 'AGOTADO':    return 'label-badge label-badge-out';
        default:           return 'label-badge label-badge-generic';
      }
    })();

    const qtyCls = ((v) => {
      if (v === 0) return 'count-zero';
      if (v <= 5) return 'count-low';
      if (v >= 50) return 'count-high';
      return 'count-normal';
    })(value);

    const header = `${esc(name)}`;

    return `
      <article class="item-card surface-card flex items-center justify-between gap-4 rounded-[24px] border border-white px-5 py-4 cursor-pointer transition" data-id="${Number(id) || id}" data-index="${i}">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-3 mb-2">
            <h3 class="item-title truncate">${header}</h3>
            ${label ? `<span class=\"inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${labelCls}\">${displayLabel}</span>` : ''}
          </div>
          <div class="item-meta flex flex-wrap items-center gap-2 text-sm">
            ${code ? `<span class=\"inline-flex items-center gap-2 rounded-full px-3 py-1 font-medium meta-chip\">ART: <span class=\"font-mono\">${esc(code)}</span></span>` : ''}
            ${corte ? `<span class=\"inline-flex items-center gap-2 rounded-full px-3 py-1 font-medium meta-chip\">Corte: <span class=\"font-mono\">${esc(corte)}</span></span>` : ''}
          </div>
        </div>
        <div class="text-right min-w-[88px]">
          <div class="text-4xl font-black ${qtyCls}">${fmtInt(value)}</div>
          <p class="item-count-sub">en ${sideName}</p>
        </div>
      </article>
    `;
  }).join('');

  if (!html) {
    ELS.itemsContainer.innerHTML = `
      <div class="rounded-[24px] border border-dashed px-6 py-12 text-center surface-card surface-empty">
        No encontramos artículos para esta vista.
      </div>
    `;
  } else {
    ELS.itemsContainer.innerHTML = html;
  }

  // Click en tarjeta => abrir detalle
  ELS.itemsContainer.querySelectorAll('.item-card').forEach(card => {
    card.addEventListener('click', () => {
  const ds = card.dataset;
  const rawId = ds.id || ds.code || ds.art || ds.sku;
  console.debug('[detail] click card id=', rawId, 'idx=', ds.index);
  const _id = Number(rawId); if (!Number.isFinite(_id)) { showToast('Artículo sin ID válido','error'); return; } openItemDetail(_id); });
  });
}

/* Búsqueda simple (por nombre, código, etiqueta) */
function applyFilter(q, opts = {}) {
  const raw = String(q ?? '');
  if (!opts.skipUpdateSearch) {
    STATE.searchTerm = raw;
  }
  const term = raw.toLowerCase().trim();
  if (!term) {
    STATE.filtered = STATE.allItems.slice();
  } else {
    STATE.filtered = STATE.allItems.filter(it => {
      const txt = `${it.name ?? ''} ${it.code ?? ''} ${it.label ?? it.etiqueta ?? ''} ${it.corte ?? ''}`.toLowerCase();
      return txt.includes(term);
    });
  }
  const comparator = buildItemComparator(STATE.sort, STATE.dir);
  STATE.filtered.sort(comparator);
  renderItems();
}

/* =========================================================
 *                   DETALLE DE ARTÍCULO
 * ======================================================= */



async function openItemDetail(itemId) {
  itemId = Number(itemId);
  if (ELS.modal && ELS.modalBody) {
    ELS.modal.classList.remove("hidden");
    ELS.modalBody.innerHTML = '<div style="padding:12px;opacity:.7;">Cargando…</div>';
  }
  setTimeout(() => { try { if (ELS.modal && ELS.modalBody && !ELS.modalBody.dataset.ready) { ELS.modal.classList.add('hidden'); } } catch {} }, 2500);
  if (!Number.isFinite(itemId)) { showToast('ID de artículo inválido','error'); if (ELS.modal) ELS.modal.classList.add('hidden'); return; }
  if (ELS.modal && ELS.modalBody) {
    ELS.modal.classList.remove("hidden");
    ELS.modalBody.innerHTML = '<div style="padding:12px;opacity:.7;">Cargando…</div>';
  }
  const log = (...a) => { try { console.debug('[detail]', ...a); } catch {} };
  try {
    const cacheKey = `item_detail_cache_v1_${itemId}`;
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
      if (cached && Date.now() - cached.ts < 60_000) {
        log('render from cache');
        STATE.currentItem = cached.data;
        try { renderItemDetailUI(cached.data); return; } catch(e){ console.error(e); }
      }
    } catch {}
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 6000);
    let data = null;
    let ok = false;
    try {
      const res = await fetch(`/api/items/${encodeURIComponent(itemId)}`, { signal: controller.signal });
      clearTimeout(t);
      ok = res.ok;
      data = await res.json().catch(() => ({}));
    } catch (e) {
      clearTimeout(t);
      console.error('fetch detail failed', e);
    }
    if (!ok) {
      const msg = (data && data.error) ? data.error : 'No se pudo cargar el detalle del artículo.';
      showToast(msg, 'error');
      if (ELS.modalBody) {
        ELS.modalBody.innerHTML = `<div class="p-5 text-sm text-slate-700 dark:text-slate-300">
          <div class="mb-3 font-medium">No se pudo abrir el detalle</div>
          <div class="opacity-80 mb-4">${msg}</div>
          <button id="detail-retry" class="px-3 py-2 rounded-md border border-slate-300 dark:border-slate-600">Reintentar</button>
        </div>`;
        const btn = document.getElementById('detail-retry');
        if (btn) btn.onclick = () => openItemDetail(itemId);
      }
      return;
    }
    try { sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data })); } catch {}
    STATE.currentItem = data;
    try {
      renderItemDetailUI(data);
      log('render ok');
    } catch (e) {
      console.error('renderItemDetailUI failed', e);
      showToast('Ocurrió un error al mostrar el detalle.', 'error');
      if (ELS.modalBody) {
        ELS.modalBody.innerHTML = `<div class="p-5 text-sm text-slate-700 dark:text-slate-300">
          <div class="mb-3 font-medium">Ocurrió un error al mostrar el detalle</div>
          <div class="opacity-80 mb-4">Reintenta o vuelve a abrir el artículo.</div>
          <button id="detail-retry" class="px-3 py-2 rounded-md border border-slate-300 dark:border-slate-600">Reintentar</button>
        </div>`;
        const btn = document.getElementById('detail-retry');
        if (btn) btn.onclick = () => openItemDetail(itemId);
      }
    }
  } catch (e) {
    console.error('openItemDetail failed', e);
    showToast('Ocurrió un error inesperado.', 'error');
    if (ELS.modalBody) {
      ELS.modalBody.innerHTML = `<div class="p-5 text-sm text-slate-700 dark:text-slate-300">
        <div class="mb-3 font-medium">No se pudo abrir el detalle</div>
        <div class="opacity-80 mb-4">Intenta nuevamente.</div>
        <button id="detail-retry" class="px-3 py-2 rounded-md border border-slate-300 dark:border-slate-600">Reintentar</button>
      </div>`;
      const btn = document.getElementById('detail-retry');
      if (btn) btn.onclick = () => openItemDetail(itemId);
    }
  }
}


function renderItemDetailUI(data) {
  const item   = data?.item || {};
  const itemId = item?.id ?? data?.id ?? null;
  const name   = item.name  ?? '';
  const code   = item.code  ?? '';
  const corte  = item.corte ?? '';
  const label  = item.label ?? item.sector ?? '';
  const sizes  = item?.sizes   || [];
  const colors = item?.colours || item?.colors || [];
  const q      = data?.quantities || {};
  const surt   = +(item?.surtidos_local || 0);

  const totals = { local: 0, online: 0 };
  colors.forEach((col) => {
    sizes.forEach((sz) => {
      totals.local += +(q?.[col]?.[sz]?.local || 0);
      totals.online += +(q?.[col]?.[sz]?.online || 0);
    });
  });
  const totalGeneral = totals.local + totals.online;
  const isOutOfStock = totalGeneral <= 0;

  const normalizedLabel = String(label || '').trim().toUpperCase();

  const labelBadge = (() => {
    if (isOutOfStock) {
      return '<span class="inline-flex items-center justify-center px-2 py-1 text-[11px] font-bold tracking-wide uppercase rounded-md shadow-sm bg-red-500 text-white">AGOTADO</span>';
    }
    if (!normalizedLabel) return '';
    const base = 'inline-flex items-center justify-center px-2 py-1 text-[11px] font-bold tracking-wide uppercase rounded-md shadow-sm';
    let tone = 'bg-slate-800 text-slate-100';
    if (normalizedLabel === 'STOCK') tone = 'bg-blue-600 text-white';
    else if (normalizedLabel === 'NUEVO') tone = 'bg-teal-500 text-white';
    else if (normalizedLabel === 'REPOSICION' || normalizedLabel === 'REPOSICIÓN') tone = 'bg-amber-500 text-white';
    return `<span class="${base} ${tone}">${esc(normalizedLabel)}</span>`;
  })();

  const isDarkMode = document.documentElement.classList.contains('dark');

  const summaryBlock = (value, caption, accent) => `
    <div class="text-right">
      <p class="text-4xl font-bold ${accent}">${fmtInt(value)}</p>
      <p class="mt-1 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">${caption}</p>
    </div>`;

  const tableSection = (sideLabel, sideKey) => {
    const isActive = STATE.currentSide === sideKey;
    const totalsBySize = Object.fromEntries(sizes.map(sz => [sz, 0]));
    let grandTotal = 0;
    const emptyState = !colors.length || !sizes.length;

    const tableTheme = isDarkMode
      ? {
          containerClass: `overflow-hidden rounded-3xl border ${isActive ? 'border-blue-500/40 shadow-2xl shadow-blue-500/20' : 'border-slate-700/80 shadow-lg shadow-black/40'} bg-slate-900/80`,
          tableClass: 'w-full text-sm',
          headerBgClass: 'bg-slate-50 dark:bg-slate-900/40',
          headerColourClass: 'px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider',
          headerSizeClass: 'px-2 py-3 text-center text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider',
          headerTotalClass: 'px-4 py-3 text-center text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider',
          bodyDivideClass: 'divide-y divide-slate-200 dark:divide-slate-700',
          bodyCellClass: 'px-2 py-2 text-center',
          qtyInputClass: 'qty-input w-20 text-center bg-slate-100 dark:bg-slate-900 border border-transparent rounded-md px-2 py-2 text-sm font-semibold text-slate-700 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent',
          colourCellWrapperClass: 'px-4 py-3 font-medium text-slate-800 dark:text-slate-100',
          rowTotalClass: 'px-4 py-3 text-center font-bold text-slate-800 dark:text-slate-100 row-total',
          colTotalClass: 'px-2 py-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200 col-total',
          totalsLabelClass: 'px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400',
          grandTotalClass: 'px-4 py-3 text-center text-sm font-extrabold text-slate-900 dark:text-slate-100 grand-total',
          emptyStateClass: 'px-6 py-10 text-center text-sm font-medium text-slate-500 dark:text-slate-400',
          footerBgClass: 'bg-slate-50 dark:bg-slate-900/40',
          summaryTotalNumberClass: 'text-slate-100'
        }
      : {
          containerClass: `overflow-hidden rounded-2xl border ${isActive ? 'border-blue-200 shadow-xl shadow-blue-100/60' : 'border-slate-200 shadow-md'} bg-white`,
          tableClass: 'w-full text-sm text-left',
          headerBgClass: 'bg-slate-50',
          headerColourClass: 'px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase tracking-wider',
          headerSizeClass: 'px-2 py-3 text-center text-xs font-semibold text-slate-600 uppercase tracking-wider',
          headerTotalClass: 'px-4 py-3 text-center text-xs font-semibold text-slate-600 uppercase tracking-wider',
          bodyDivideClass: 'divide-y divide-slate-200',
          bodyCellClass: 'px-2 py-2 text-center',
          qtyInputClass: 'qty-input w-20 text-center bg-slate-100 border border-transparent rounded-md px-2 py-2 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent',
          colourCellWrapperClass: 'px-4 py-3 font-medium text-slate-900',
          rowTotalClass: 'px-4 py-3 text-center font-bold text-slate-900 row-total',
          colTotalClass: 'px-2 py-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-700 col-total',
          totalsLabelClass: 'px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-600',
          grandTotalClass: 'px-4 py-3 text-center text-sm font-extrabold text-slate-900 grand-total',
          emptyStateClass: 'px-6 py-10 text-center text-sm font-medium text-slate-600',
          footerBgClass: 'bg-slate-50',
          summaryTotalNumberClass: 'text-slate-900'
        };

    const buildColourCell = (col, swatchStyle) => {
      const safe = esc(col);
      
    const localBtnClass = STATE.currentSide === 'local'
      ? 'bg-white text-slate-900 font-semibold shadow-md'
      : 'text-slate-500 font-medium hover:bg-white/80';
    const onlineBtnClass = STATE.currentSide === 'online'
      ? 'bg-white text-slate-900 font-semibold shadow-md'
      : 'text-slate-500 font-medium hover:bg-white/80';

    modalMarkup = `
      <div class="detail-modal-wrapper detail-modal-wrapper--light">
        <div class="detail-modal-card max-w-3xl w-full">
          <div class="bg-white rounded-[26px] shadow-xl shadow-blue-100/40 border border-slate-200 overflow-hidden">
            <header class="px-5 py-4 border-b border-slate-200 bg-white flex flex-wrap items-start justify-between gap-4">
              <div class="space-y-2 min-w-[220px]">
                <div class="flex flex-wrap items-center gap-3">
                  <h2 class="text-2xl font-bold text-slate-900">${esc(name)}</h2>
                  ${labelBadge}
                </div>
                <div class="flex flex-wrap items-center gap-3 text-sm">
                  ${code ? `<span class="px-3 py-1 font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded-lg shadow-sm">ART: <span class="font-mono font-bold text-slate-800">${esc(code)}</span></span>` : ''}
                  ${corte ? `<span class="px-3 py-1 font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded-lg shadow-sm">Corte: <span class="font-mono font-bold text-slate-800">${esc(corte)}</span></span>` : ''}
                </div>
              </div>
              <div class="flex flex-col items-end gap-3">
                <div class="grid grid-cols-2 gap-5 text-right">
                  <div>
                    <p class="text-xs font-semibold uppercase tracking-wider text-slate-500">Stock Local</p>
                    <p class="text-4xl font-bold text-blue-600">${fmtInt(totals.local)}</p>
                  </div>
                  <div>
                    <p class="text-xs font-semibold uppercase tracking-wider text-slate-500">Stock Online</p>
                    <p class="text-4xl font-bold text-violet-500">${fmtInt(totals.online)}</p>
                  </div>
                </div>
                <button class="detail-modal-close shrink-0 p-2 rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-600 transition" id="btn-close-item" aria-label="Cerrar detalle">
                  <svg class="w-6 h-6" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
            </header>

            <main class="px-6 py-6 bg-blue-50 space-y-6">
              <div class="flex justify-center">
                <div class="bg-white/70 backdrop-blur-sm p-1 rounded-full flex space-x-1 border border-slate-200">
                  <button type="button" class="py-2 px-8 rounded-full text-sm transition-all ${localBtnClass}" data-detail-side="local">Local</button>
                  <button type="button" class="py-2 px-8 rounded-full text-sm transition-all ${onlineBtnClass}" data-detail-side="online">Online</button>
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-5">
                ${summaryCardLight(totals.local, 'Stock Local')}
                ${summaryCardLight(totals.online, 'Stock Online')}
                ${summaryCardLight(totalGeneral, 'Stock Total')}
              </div>

              <div class="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <div class="space-y-6">
                  ${mainSection}
                </div>
                <aside class="space-y-6 ${STATE.currentSide !== 'local' ? 'hidden' : ''}">
                  <div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-md">
                    <h3 class="text-sm font-semibold text-slate-500 mb-3 uppercase tracking-wider">Stock Surtido</h3>
                    <div class="flex items-center justify-between gap-4">
                      <p class="font-medium text-slate-700">Cantidad disponible (Local)</p>
                      <input type="number" id="surtidos-local" min="0" step="1" value="${surt}" class="w-24 text-center font-bold text-slate-900 bg-white border border-slate-300 rounded-md py-2 focus:outline-none focus:ring-2 focus:ring-blue-500">
                    </div>
                  </div>
                </aside>
              </div>
            </main>

            <footer class="bg-slate-50 px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200">
              <button class="flex items-center gap-2 text-sm font-medium text-red-500 hover:text-red-700 hover:bg-red-50 px-3 py-2 rounded-lg transition" id="btn-delete-item">
                <svg class="w-5 h-5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm4 0a1 1 0 012 0v6a1 1 0 11-2 0V8z" clip-rule="evenodd" /></svg>
                Eliminar artículo
              </button>
              <div class="flex items-center gap-3">
                <button class="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg shadow-sm hover:bg-slate-100 transition" id="btn-withdraw">Retirar</button>
                <button class="px-5 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg shadow-sm hover:bg-blue-700 transition" id="btn-save-item">Guardar cambios</button>
              </div>
            </footer>
          </div>
        </div>
      </div>
    `;
  }

  ELS.modalBody.innerHTML = modalMarkup;
  try { ELS.modalBody.dataset.ready = '1'; } catch {}
  ELS.modalBody.classList.toggle('light-article-detail', !isDarkMode);

  byId('btn-save-item').onclick   = () => saveItemChanges(itemId);
  byId('btn-delete-item').onclick = () => deleteItem(itemId);
  byId('btn-close-item').onclick  = () => ELS.modal.classList.add('hidden');
  const btnW = byId('btn-withdraw');
  if (btnW) btnW.onclick = () => openWithdrawOverlay({
    side: STATE.currentSide,
    item,
    colours: colors,
    sizes,
    quantities: q,
    surtidosLocal: surt
  });

  ELS.modalBody.querySelectorAll('[data-detail-side]').forEach(btn => {
    const side = btn.getAttribute('data-detail-side');
    if (!side) return;
    btn.addEventListener('click', () => setSide(side));
  });

  ELS.modalBody.querySelectorAll('.qty-input').forEach(inp => {
    inp.addEventListener('input', recalcTotalsLive);
  });

  ELS.modal?.classList.remove('hidden');
}
}

/* Cambio de lado en el segmentado */
function setSide(which) {
  const side = (which === 'online') ? 'online' : 'local';
  STATE.currentSide = side;
  if (typeof window.__updateKpiSideTitle === 'function') window.__updateKpiSideTitle(side);
  // Actualizar UI de segmentado
  if (ELS.segLocal && ELS.segOnline) {
    const apply = (el, on) => {
      if (!el) return;
      el.classList.toggle('is-active', on);
      el.classList.toggle('is-inactive', !on);
    };
    apply(ELS.segLocal, side==='local');
    apply(ELS.segOnline, side==='online');
  }
  // Re-renderizar lista (y si hay modal abierta, volver a cargar detalle)
  renderItems();
  if (!ELS.modal.classList.contains('hidden') && STATE.currentItem?.item?.id) {
    // reabrir el detalle en el lado seleccionado
    openItemDetail(STATE.currentItem.item.id);
  }
  updateKPIs();
  updateActiveFilterUI();
}

/* KPIs dependientes del lado actual */
function updateKPIs() {
  // Sumas totales por lado respecto al dataset actual
  let sumLocal = 0, sumOnline = 0, repoLocal = 0, repoOnline = 0;
  for (const it of STATE.allItems) {
    const lbl = String(it.label||'').toUpperCase();
    const l = +(it.local_total  ?? it.local  ?? 0);
    const o = +(it.online_total ?? it.online ?? 0);
    sumLocal  += l; sumOnline += o;
    if (lbl === 'REPOSICION' || lbl === 'STOCK') { repoLocal += l; repoOnline += o; }
  }
  const totalSide = STATE.currentSide === 'local' ? sumLocal : sumOnline;
  const repoSide  = STATE.currentSide === 'local' ? repoLocal : repoOnline;
  if (ELS.kpiTotalSide) ELS.kpiTotalSide.textContent = fmtInt(totalSide);
  if (ELS.kpiRepoSide)  ELS.kpiRepoSide.textContent  = fmtInt(repoSide);
  // Retirados se obtiene del historial (resumen); se actualiza async
  updateRetiradosKPI();
  if (typeof window.__updateKpiSideTitle === 'function') window.__updateKpiSideTitle(STATE.currentSide);
}

async function updateRetiradosKPI() {
  const side = STATE.currentSide;
  if (STATE.retirosCache.local != null && STATE.retirosCache.online != null) {
    if (ELS.kpiRetirados) ELS.kpiRetirados.textContent = fmtInt(STATE.retirosCache[side] || 0);
    return;
  }
  // No reseteo visual: dejo el valor previo y prefetch en segundo plano
  prefetchRetiradosIfNeeded().then(() => {
    if (ELS.kpiRetirados) ELS.kpiRetirados.textContent = fmtInt(STATE.retirosCache[STATE.currentSide] || 0);
  }).catch(()=>{});
}

async function prefetchRetiradosIfNeeded(force=false) {
  const TTL = 120000; // 2 min
  if (!force && STATE.retirosCache.ts && (Date.now() - STATE.retirosCache.ts) < TTL
      && STATE.retirosCache.local != null && STATE.retirosCache.online != null) return;
  try {
    const res = await fetch('/api/history/summary');
    const data = await res.json();
    if (!res.ok || !data?.summary) return;
    STATE.retirosCache.local  = +(data.summary.sumLocal  || 0);
    STATE.retirosCache.online = +(data.summary.sumOnline || 0);
    STATE.retirosCache.ts = Date.now();
  } catch {}
}

// Marcar KPI activo según filtro actual
function updateActiveFilterUI() {
  const highlight = (el, on) => {
    if (!el) return;
    el.classList.toggle('is-active', on);
    el.classList.toggle('is-inactive', !on);
  };
  highlight(ELS.kpiCardStock, !STATE.filterRepoOnly);
  highlight(ELS.kpiCardRepo, !!STATE.filterRepoOnly);
  if (ELS.kpiCardRet) {
    ELS.kpiCardRet.classList.remove('is-active');
    ELS.kpiCardRet.classList.add('is-inactive');
  }
}

function setKpiLoading(on) { /* no-op visual intencional */ }

/* Recalcular totales de tabla al tipear */
function recalcTotalsLive() {
  const section = this.closest('.table-section');
  if (!section) return;

  // Totales por fila
  section.querySelectorAll('tbody tr').forEach(tr => {
    const inputs = tr.querySelectorAll('.qty-input');
    if (!inputs.length) return;
    let sum = 0;
    inputs.forEach(i => sum += Math.max(0, +i.value || 0));
    const cell = tr.querySelector('.row-total');
    if (cell) cell.textContent = fmtInt(sum);
  });

  // Totales por columna + gran total
  const sizes = [...new Set([...section.querySelectorAll('.qty-input')].map(i => i.dataset.size))];
  let grand = 0;
  sizes.forEach(sz => {
    let col = 0;
    section.querySelectorAll(`.qty-input[data-size="${CSS.escape(sz)}"]`).forEach(i => {
      col += Math.max(0, +i.value || 0);
    });
    const td = section.querySelector(`.col-total[data-size="${CSS.escape(sz)}"]`);
    if (td) td.textContent = fmtInt(col);
    grand += col;
  });
  const g = section.querySelector('.grand-total');
  if (g) g.textContent = fmtInt(grand);
}

/* Guardar cambios (cantidades editadas y surtidos) */
async function saveItemChanges(itemId) {
  // Recolectar cantidades
  const collect = (side) => {
    const out = {};
    ELS.modalBody.querySelectorAll(`.qty-input[data-side="${side}"]`).forEach(inp => {
      const c = inp.dataset.colour;
      const s = inp.dataset.size;
      const v = Math.max(0, Math.floor(+inp.value || 0));
      out[c] ??= {};
      out[c][s] = v;
    });
    return out;
  };

  const payload = {
    local:  collect('local'),
    online: collect('online'),
    surtidos_local: Math.max(0, Math.floor(+byId('surtidos-local')?.value || 0))
  };

  const res = await fetch(`/api/items/${encodeURIComponent(itemId)}`, {
    method: 'PUT',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) { showToast(data?.error || 'No se pudo guardar el artículo','error'); return; }
  showToast('Cambios guardados','success');
  ELS.modal.classList.add('hidden');
  await loadDashboard();
}

/* Eliminar artículo */
async function deleteItem(itemId) {
  showConfirm('Esto eliminará el artículo y sus cantidades. ¿Continuar?', async () => {
    const res = await fetch(`/api/items/${encodeURIComponent(itemId)}`, { method:'DELETE' });
    const data = await res.json();
    if (!res.ok) { showToast(data?.error || 'No se pudo eliminar el artículo','error'); return; }
    showToast('Artículo eliminado','success');
    ELS.modal.classList.add('hidden');
    await loadDashboard();
  });
}

/* =========================================================
 *                  OVERLAY DE RETIRO
 *   - oculta el resto del contenido con .withdrawing
 * ======================================================= */

function openWithdrawOverlay({ side, item, colours, sizes, quantities, surtidosLocal }) {
  ELS.modalBody.classList.add('withdrawing');
  const overlay = document.createElement('div');
  overlay.className = 'withdraw-overlay';
  const sideLabel = side === 'local' ? 'Local' : 'Online';
  const title = `Retiro – ${esc(item?.name || '')} (${sideLabel})`;

  const buildTable = () => {
    let html = '';
    html += `
    <div class="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
      <div class="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
        <h3 class="text-lg font-bold text-slate-800 dark:text-slate-200">${title}</h3>
      </div>
      <div class="p-4">
        <div class="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
          <table class="min-w-full">
            <thead class="bg-slate-50 dark:bg-slate-900/30">
              <tr>
                <th class="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400">Color</th>
                ${sizes.map(s=>`<th class=\"px-3 py-3 text-center text-xs font-semibold text-slate-600 dark:text-slate-400\">${esc(s)}</th>`).join('')}
                <th class="px-4 py-3 text-center text-xs font-semibold text-slate-600 dark:text-slate-400">Total</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200 dark:divide-slate-700">`;
    let grand = 0;
    colours.forEach(c => {
      let row = 0;
      html += `<tr><td class="px-4 py-3 font-medium text-slate-800 dark:text-slate-200">${esc(c)}</td>`;
      sizes.forEach(s => {
        const v = +(quantities?.[c]?.[s]?.[side] || 0);
        row += v;
        html += `<td class=\"px-3 py-3 text-center\"><div class=\"flex flex-col items-center\"><input class=\"w-input w-20 text-center font-bold bg-slate-100 dark:bg-slate-900 rounded-md p-2 focus:outline-none focus:ring-2 focus:ring-blue-500\" type=\"number\" min=\"0\" step=\"1\" data-colour=\"${esc(c)}\" data-size=\"${esc(s)}\" value=\"0\"><span class=\"text-xs text-slate-400 mt-1\">Disp: ${fmtInt(v)}</span></div></td>`;
      });
      grand += row;
      html += `<td class="px-4 py-3 text-center font-bold text-slate-800 dark:text-slate-200">${fmtInt(row)}</td></tr>`;
    });
    html += `</tbody></table></div>`;
    if (side === 'local') {
      html += `
        <div class="mt-6">
          <h3 class="text-sm font-semibold text-slate-500 dark:text-slate-400 mb-2 uppercase tracking-wider">Stock Surtido</h3>
          <div class="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-4 flex justify-between items-center">
            <p class="font-medium text-slate-700 dark:text-slate-300">Cantidad disponible (Local): <span class="font-bold text-blue-600">${fmtInt(surtidosLocal)}</span></p>
            <div class="flex items-center gap-2">
              <label for="w-surtidos" class="text-sm font-medium">Retirar:</label>
              <input id="w-surtidos" type="number" min="0" step="1" value="0" class="w-24 text-center font-bold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 rounded-md p-2 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>
          </div>
        </div>`;
    }
    html += `
      </div>
      <div class="bg-slate-50 dark:bg-slate-900 p-4 flex justify-between items-center rounded-b-2xl border-t border-slate-200 dark:border-slate-700">
        <div>
          <button class="px-5 py-2 text-sm font-semibold text-white bg-red-600 rounded-lg shadow-sm hover:bg-red-700" id="w-all">Retirar Todo</button>
        </div>
        <div class="flex items-center gap-3">
          <button class="px-5 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg shadow-sm hover:bg-slate-50" id="w-cancel">Cancelar</button>
          <button class="px-6 py-2 text-sm font-semibold text-white bg-green-600 rounded-lg shadow-sm hover:bg-green-700 flex items-center gap-2" id="w-confirm">Confirmar Retiro</button>
        </div>
      </div>
    </div>`;
    return html;
  };

  overlay.innerHTML = buildTable();
  (ELS.modalBody.closest('.modal-content') || ELS.modalBody).appendChild(overlay);

  // cancelar
  overlay.querySelector('#w-cancel').onclick = () => {
    overlay.remove();
    ELS.modalBody.classList.remove('withdrawing');
  };

  // retirar todo (no incluye surtidos para Online)
  
overlay.querySelector('#w-all').onclick = () => {
  const allInputs = overlay.querySelectorAll('.w-input, .qty-input');
  allInputs.forEach(inp => {
    const colour = inp.dataset.colour || inp.getAttribute('data-colour');
    const size   = inp.dataset.size   || inp.getAttribute('data-size');
    if (colour && size) {
      const avail = +(quantities?.[colour]?.[size]?.[side] || 0);
      inp.value = String(avail);
    } else {
      const cell = inp.closest('.withdraw-cell') || inp.closest('td');
      const text = cell ? (cell.querySelector('.avail')?.textContent || cell.textContent || '') : '';
      const num  = +(String(text).replace(/[^0-9]/g, '') || 0);
      inp.value = String(num);
    }
  });
  if (side === 'local') {
    const sInp = byId('w-surtidos') || byId('surtidos-local');
    if (sInp) sInp.value = String(Math.max(0, +surtidosLocal || 0));
  }
};


  // confirmar retiro
  overlay.querySelector('#w-confirm').onclick = async () => {
    // recolectar
    const pack = {};
    overlay.querySelectorAll('.w-input').forEach(inp => {
      const c = inp.dataset.colour;
      const s = inp.dataset.size;
      const v = Math.max(0, Math.floor(+inp.value || 0));
      if (!v) return;
      pack[c] ??= {};
      pack[c][s] = v;
    });

    const payload = { side, withdrawals: pack };
    if (side === 'local') {
      payload.surtidos = Math.max(0, Math.floor(+byId('w-surtidos')?.value || 0));
    }

    const res = await fetch(`/api/items/${item.id}/withdraw`, {
      method: 'POST',
      headers: {'content-type':'application/json'},
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) { showToast(data?.error || 'No se pudo confirmar el retiro','error'); return; }
    showToast('Retiro registrado','success');
    overlay.remove();
    ELS.modalBody.classList.remove('withdrawing');
    // cierro modal de detalle y refresco dashboard
    ELS.modal.classList.add('hidden');
    await loadDashboard();
  };
}

/* =========================================================
 *                        HISTORIAL
 *   - listado paginado (10)
 *   - ver detalle
 *   - eliminar registro
 * ======================================================= */

if (ELS.btnHistory)  ELS.btnHistory.onclick  = () => showHistory(1);
if (ELS.btnDashboard) ELS.btnDashboard.onclick = () => showDashboard();
// Controles de lado dentro del historial
const HSEG_LOCAL  = document.getElementById('hseg-local');
const HSEG_ONLINE = document.getElementById('hseg-online');
if (HSEG_LOCAL)  HSEG_LOCAL.addEventListener('click',  () => switchHistorySide('local'));
if (HSEG_ONLINE) HSEG_ONLINE.addEventListener('click', () => switchHistorySide('online'));

const HISTORY_RANGE_KEYS = ['all', 'today', 'week', 'month'];

function formatDateYMD(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDateHuman(date) {
  return date.toLocaleDateString('es-AR', { day: '2-digit', month: 'short' });
}

function computeHistoryRangeMeta(rangeKey) {
  const key = HISTORY_RANGE_KEYS.includes(rangeKey) ? rangeKey : 'all';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let fromDate = null;
  let toDate = null;
  let helper = '';
  let buttonLabel = 'Filtrar por fecha';
  let menuLabel = 'Todos los registros';

  if (key === 'today') {
    fromDate = new Date(today);
    toDate = new Date(today);
    helper = formatDateHuman(today);
    buttonLabel = 'Hoy';
    menuLabel = 'Hoy';
  } else if (key === 'week') {
    const start = new Date(today);
    const day = start.getDay();
    const diff = day === 0 ? -6 : 1 - day; // lunes como inicio
    start.setDate(start.getDate() + diff);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    fromDate = start;
    toDate = end;
    helper = `${formatDateHuman(start)} – ${formatDateHuman(end)}`;
    buttonLabel = 'Esta semana';
    menuLabel = 'Esta semana';
  } else if (key === 'month') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    fromDate = start;
    toDate = end;
    helper = `${formatDateHuman(start)} – ${formatDateHuman(end)}`;
    buttonLabel = 'Este mes';
    menuLabel = 'Este mes';
  } else {
    buttonLabel = 'Filtrar por fecha';
    menuLabel = 'Todos los registros';
  }

  return {
    key,
    from: fromDate ? formatDateYMD(fromDate) : null,
    to: toDate ? formatDateYMD(toDate) : null,
    helper,
    buttonLabel,
    menuLabel,
  };
}

function historyRangeKey() {
  const range = STATE.historyDateRange || 'all';
  const from = STATE.historyDateFrom || '';
  const to = STATE.historyDateTo || '';
  return `${range}_${from}_${to}`;
}

function historyCacheKey(side, page = 1) {
  return `history_cache_v1_${side}_p${page}_${historyRangeKey()}`;
}

function buildHistoryQuery(page, side) {
  const params = new URLSearchParams({
    page: String(page),
    limit: '10',
    side: side || 'local',
  });
  if (STATE.historyDateFrom) params.set('from', STATE.historyDateFrom);
  if (STATE.historyDateTo) params.set('to', STATE.historyDateTo);
  return params.toString();
}

function isDefaultHistoryRange() {
  return !STATE.historyDateFrom && !STATE.historyDateTo && (STATE.historyDateRange === 'all');
}

function updateHistoryDateButtonUI(meta) {
  if (!ELS.historyDateBtn) return;
  if (ELS.historyDateLabel) {
    ELS.historyDateLabel.textContent = meta.key === 'all' ? 'Filtrar por fecha' : meta.buttonLabel;
  }
  if (ELS.historyDateHelper) {
    ELS.historyDateHelper.textContent = meta.key === 'all' ? '' : meta.helper;
  }
  ELS.historyDateBtn.classList.toggle('has-selection', meta.key !== 'all');
}

function updateHistoryDateMenuActive(activeKey) {
  if (!ELS.historyDateMenu) return;
  ELS.historyDateMenu.querySelectorAll('button[data-range]').forEach(btn => {
    const key = btn.getAttribute('data-range') || 'all';
    const isActive = key === activeKey;
    btn.setAttribute('aria-pressed', String(isActive));
    btn.classList.toggle('is-active', isActive);
    const helperSpan = btn.querySelector('[data-range-helper]');
    const meta = computeHistoryRangeMeta(key);
    if (helperSpan) helperSpan.textContent = meta.helper || (meta.key === 'all' ? 'Mostrar todo' : '');
  });
}

function applyHistoryDateRange(rangeKey) {
  const meta = computeHistoryRangeMeta(rangeKey);
  STATE.historyDateRange = meta.key;
  STATE.historyDateFrom = meta.from;
  STATE.historyDateTo = meta.to;
  updateHistoryDateButtonUI(meta);
  updateHistoryDateMenuActive(meta.key);
  const side = STATE.historySide || STATE.currentSide || 'local';
  const had = hydrateHistoryFromCache(side, 1);
  if (!had) showHistoryLoading();
  loadHistory(1, side).catch(()=>{});
  if (isDefaultHistoryRange()) {
    prefetchHistoryCacheForSide('local');
    prefetchHistoryCacheForSide('online');
  }
}

function switchHistorySide(side) {
  STATE.historySide = (side === 'online') ? 'online' : 'local';
  if (HSEG_LOCAL && HSEG_ONLINE) {
    const apply = (el, on) => {
      if (!el) return;
      el.classList.toggle('is-active', on);
      el.classList.toggle('is-inactive', !on);
    };
    apply(HSEG_LOCAL, STATE.historySide==='local');
    apply(HSEG_ONLINE, STATE.historySide==='online');
  }
  // Pintar al instante desde cache si existe
  const had = hydrateHistoryFromCache(STATE.historySide, 1);
  if (!had) showHistoryLoading();
  // Disparar refresh en segundo plano para mantener datos al día
  loadHistory(1, STATE.historySide).catch(()=>{});
  // Prefetch del otro lado para cambios instantáneos
  if (isDefaultHistoryRange()) {
    prefetchHistoryCacheForSide(STATE.historySide === 'local' ? 'online' : 'local');
  }
}

async function showHistory(page=1, forceSide=null) {
  ELS.dashboardRoot?.classList.add('hidden');
  ELS.historyView?.classList.remove('hidden');
  ELS.btnHistory?.classList.add('hidden');
  ELS.btnDashboard?.classList.remove('hidden');
  // Forzar lado inicial del historial igual al lado activo del dashboard
  const side = (forceSide || STATE.currentSide || 'local');
  STATE.historySide = side;
  const meta = computeHistoryRangeMeta(STATE.historyDateRange);
  updateHistoryDateButtonUI(meta);
  updateHistoryDateMenuActive(meta.key);
  if (typeof window.__setActiveMenu === 'function') window.__setActiveMenu('history');
  // Actualizar estado visual del segmentado de historial
  const HSEG_LOCAL  = document.getElementById('hseg-local');
  const HSEG_ONLINE = document.getElementById('hseg-online');
  if (HSEG_LOCAL && HSEG_ONLINE) {
    const apply = (el, on) => {
      if (!el) return;
      el.classList.toggle('is-active', on);
      el.classList.toggle('is-inactive', !on);
    };
    apply(HSEG_LOCAL, side==='local');
    apply(HSEG_ONLINE, side==='online');
  }
  const had = hydrateHistoryFromCache(side, page);
  if (!had) showHistoryLoading();
  loadHistory(page, side).catch(()=>{});
  // Prefetch del otro lado para que el cambio sea instantáneo
  if (isDefaultHistoryRange()) {
    prefetchHistoryCacheForSide(side === 'local' ? 'online' : 'local');
  }
}

function showDashboard() {
  ELS.historyView?.classList.add('hidden');
  ELS.dashboardRoot?.classList.remove('hidden');
  ELS.btnDashboard?.classList.add('hidden');
  ELS.btnHistory?.classList.remove('hidden');
  if (typeof window.__setActiveMenu === 'function') window.__setActiveMenu('home');
}

// Exponer funciones para que ui.js pueda llamar
window.showHistory = showHistory;
window.showDashboard = showDashboard;

async function loadHistory(page=1, sideArg=null) {
  const side = sideArg || STATE.historySide || STATE.currentSide || 'local';
  // cancelar solicitud previa si existe
  try { STATE.historyAbort?.abort(); } catch {}
  const controller = new AbortController();
  STATE.historyAbort = controller;
  const seq = ++STATE.historySeq;
  const query = buildHistoryQuery(page, side);
  const res = await fetch(`/api/history?${query}`,{ signal: controller.signal });
  const data = await res.json();
  // ignorar respuestas viejas o de lado distinto
  if (seq !== STATE.historySeq || (STATE.historySide||STATE.currentSide||'local') !== side) return;
  renderHistoryList(data.items || [], data);
  renderHistoryPager(data);
  if (page === 1) {
    try { sessionStorage.setItem(historyCacheKey(side, 1), JSON.stringify({ ts:Date.now(), data })); } catch {}
  }
}

function hydrateHistoryFromCache(side, page) {
  if (page !== 1) return false;
  try {
    const raw = sessionStorage.getItem(historyCacheKey(side, page));
    if (!raw) return false;
    const obj = JSON.parse(raw);
    if (!obj?.data) return false;
    const TTL = 120000;
    const fresh = (Date.now() - (obj.ts||0)) < TTL;
    const d = obj.data;
    renderHistoryList(d.items || [], d);
    renderHistoryPager(d);
    return fresh;
  } catch { return false; }
}

function showHistoryLoading() {
  if (!ELS.historyList) return;
  if (ELS.historyEmpty) ELS.historyEmpty.classList.add('hidden');
  ELS.historyList.innerHTML = '<tr><td colspan="5" class="px-6 py-6 text-center text-slate-500 dark:text-slate-400">Cargando…</td></tr>';
  if (ELS.historySummary) ELS.historySummary.innerHTML = '';
}

function renderHistoryList(items, meta = {}) {
  if (!ELS.historyList) return;
  const tbody = ELS.historyList;
  tbody.innerHTML = '';
  const total = Number(meta.total || 0);
  const page = Number(meta.page || 1);
  const limit = Number(meta.limit || 10);
  const emptyEl = ELS.historyEmpty;
  const summaryEl = ELS.historySummary;

  const fmtWhen = (s) => {
    const d = new Date((s || '').replace(' ', 'T'));
    if (isNaN(d.getTime())) return '';
    const fecha = d.toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' });
    const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: true }).toLowerCase();
    return `${fecha}, ${hora}`;
  };

  if (!items.length) {
    if (emptyEl) emptyEl.classList.remove('hidden');
    if (summaryEl) summaryEl.innerHTML = total
      ? `Mostrando <span class="font-semibold text-slate-900 dark:text-slate-200">0</span> de <span class="font-semibold text-slate-900 dark:text-slate-200">${fmtInt(total)}</span> resultados`
      : 'Sin retiros registrados';
    return;
  }

  if (emptyEl) emptyEl.classList.add('hidden');

  const start = (page - 1) * limit + 1;
  const end = start + items.length - 1;
  if (summaryEl) summaryEl.innerHTML = `Mostrando <span class="font-semibold text-slate-900 dark:text-slate-200">${fmtInt(start)}-${fmtInt(end)}</span> de <span class="font-semibold text-slate-900 dark:text-slate-200">${fmtInt(total)}</span> resultados`;

  items.forEach((it) => {
    const tr = document.createElement('tr');
    tr.className = 'history-table-row transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-700/30';
    const name = it.item?.name ?? it.name ?? '';
    const code = it.item?.code ?? it.code ?? '';
    const corte = it.item?.corte ?? it.corte ?? '';
    const when = fmtWhen(it.created_at);
    const bid = it.batch_id ?? '';
    const local = Number(it.local_qty || 0);
    const online = Number(it.online_qty || 0);
    const totalQty = Number(it.total_qty || 0);

    const qtyText = totalQty ? `-${fmtInt(Math.abs(totalQty))}` : '0';
    const qtyBadgeClass = totalQty
      ? 'history-qty history-qty-negative'
      : 'history-qty history-qty-zero';

    const chips = [];
    if (code) chips.push(`<span class=\"history-detail-chip\">ART: <span class=\"chip-value\">${esc(code)}</span></span>`);
    if (corte) chips.push(`<span class=\"history-detail-chip\">Corte: <span class=\"chip-value\">${esc(corte)}</span></span>`);
    const chipsHtml = chips.join('');

    tr.innerHTML = `
      <td class="px-6 py-4 align-top">
        <div class="history-article-name text-base font-semibold text-slate-900 dark:text-slate-100">${esc(name)}</div>
      </td>
      <td class="px-6 py-4 align-top text-sm text-slate-600 dark:text-slate-400">
        ${chipsHtml ? `<div class=\"mb-2 flex flex-wrap items-center gap-2\">${chipsHtml}</div>` : ''}
        <div class="text-xs text-slate-500 dark:text-slate-400">Local: ${fmtInt(local)} • Online: ${fmtInt(online)}</div>
      </td>
      <td class="px-6 py-4 align-top text-center">
        <span class="${qtyBadgeClass}">${qtyText}</span>
      </td>
      <td class="px-6 py-4 align-top text-sm text-slate-600 dark:text-slate-300">
        <span>${esc(when)}</span>
      </td>
      <td class="px-6 py-4 align-top">
        <div class="flex items-center gap-3">
          <button type="button" class="font-semibold text-blue-600 transition hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-30 dark:text-blue-300 dark:hover:text-blue-200" data-view="${bid}" ${!bid ? 'disabled' : ''}>Ver</button>
          <button type="button" class="inline-flex h-9 w-9 items-center justify-center rounded-full border border-transparent text-slate-400 transition hover:border-red-500 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-500 dark:hover:bg-red-900/30 dark:hover:text-red-300" data-delete="${bid}" aria-label="Eliminar" ${!bid ? 'disabled' : ''}>
            <svg class="w-5 h-5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm4 0a1 1 0 012 0v6a1 1 0 11-2 0V8z" clip-rule="evenodd"/></svg>
          </button>
        </div>
      </td>
    `;

    const viewBtn = tr.querySelector('[data-view]');
    if (viewBtn && bid) viewBtn.onclick = () => viewHistoryEntry(bid);
    const delBtn = tr.querySelector('[data-delete]');
    if (delBtn && bid) delBtn.onclick = () => deleteHistoryEntry(bid);
    tbody.appendChild(tr);
  });
}

function renderHistoryPager(meta = {}) {
  if (!ELS.historyPager) return;
  const container = ELS.historyPager;
  container.innerHTML = '';
  const page = Number(meta.page || 1);
  const limit = Number(meta.limit || 10);
  const total = Number(meta.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / (limit || 1)));
  if (totalPages <= 1) return;

  const createButton = (label, targetPage, { disabled = false, active = false, ariaLabel = null, icon = null } = {}) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.page = targetPage;
    if (icon) {
      btn.innerHTML = icon;
    } else {
      btn.textContent = label;
    }
    if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
    if (active) btn.classList.add('is-active');
    if (disabled) {
      btn.disabled = true;
    } else {
      btn.addEventListener('click', () => {
        if (targetPage === page) return;
        showHistoryLoading();
        loadHistory(targetPage).catch(() => {});
      });
    }
    li.appendChild(btn);
    container.appendChild(li);
  };

  const addEllipsis = () => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = '…';
    span.className = 'px-2 text-sm font-semibold text-slate-400 dark:text-slate-500 select-none';
    li.appendChild(span);
    container.appendChild(li);
  };

  const prevIcon = '<svg class="w-2.5 h-2.5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 6 10"><path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 1 1 5l4 4"/></svg>';
  const nextIcon = '<svg class="w-2.5 h-2.5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 6 10"><path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m1 9 4-4-4-4"/></svg>';

  createButton('Anterior', page - 1, { disabled: page <= 1, ariaLabel: 'Página anterior', icon: prevIcon });

  const pagesToShow = new Set([1, totalPages, page - 1, page, page + 1]);
  const ordered = Array.from(pagesToShow)
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);

  let prev = null;
  for (const p of ordered) {
    if (prev !== null && p - prev > 1) addEllipsis();
    createButton(String(p), p, { active: p === page });
    prev = p;
  }

  createButton('Siguiente', page + 1, { disabled: page >= totalPages, ariaLabel: 'Página siguiente', icon: nextIcon });
}

async function viewHistoryEntry(batchId) {
  // Abrir modal de inmediato y mostrar placeholder
  if (ELS.modal && ELS.modalBody) {
    ELS.modal.classList.remove("hidden");
    ELS.modalBody.innerHTML = '<div style="padding:12px;opacity:.7;">Cargando…</div>';
  }

  const cacheKey = `history_batch_cache_v1_${batchId}`;
  // Pintar desde cache si está fresco
  try {
    const raw = sessionStorage.getItem(cacheKey);
    if (raw) {
      const obj = JSON.parse(raw);
      if (obj && (Date.now() - (obj.ts||0)) < 60000 && obj.data) {
        try { renderHistoryEntryUI(obj.data); } catch {}
      }
    }
  } catch {}

  const res = await fetch(`/api/history/${encodeURIComponent(batchId)}`);
  const data = await res.json();
  if (!res.ok) { showToast(data?.error || 'No se pudo cargar','error'); return; }

  // Guardar cache fresca
  try { sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data })); } catch {}

  renderHistoryEntryUI(data);
}

function renderHistoryEntryUI(data) {
  const batch = data.batch ?? {};
  const item = batch.item ?? {};
  const local = data.local ?? {};
  const online = data.online ?? {};
  const createdAt = batch.created_at ?? '';

  const formatDateTime = (s) => {
    const d = new Date((s || '').replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) return '';
    const fecha = d.toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' });
    const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: true }).toLowerCase();
    return `${fecha}, ${hora}`;
  };

  const calculateTotal = (sideData = {}) => {
    const q = sideData.quantities || {};
    let total = 0;
    Object.keys(q).forEach((colour) => {
      Object.values(q[colour] || {}).forEach((v) => { total += Number(v) || 0; });
    });
    total += Number(sideData.surtidos || 0);
    total += Number(sideData.surtidos_local || 0);
    return total;
  };

  const totalLocal = calculateTotal(local);
  const totalOnline = calculateTotal(online);

  const preferSide = STATE.historySide || STATE.currentSide || 'local';
  const preferLabel = preferSide === 'online' ? 'Retiro Online' : 'Retiro Local';

  const metaBadges = [];
  if (item.code) metaBadges.push(`<span class="history-detail-badge">ART: <span class="badge-value">${esc(item.code)}</span></span>`);
  if (item.corte) metaBadges.push(`<span class="history-detail-badge">Corte: <span class="badge-value">${esc(item.corte)}</span></span>`);

  const extractSizes = (quantities = {}) => {
    const set = new Set();
    Object.keys(quantities).forEach((colour) => {
      Object.keys(quantities[colour] || {}).forEach((size) => set.add(size));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  };

  const renderSideSection = (label, key, sideData = {}) => {
    const quantities = sideData.quantities || {};
    const colours = Object.keys(quantities);
    const sizes = extractSizes(quantities);
    const surtidos = Number(sideData.surtidos ?? sideData.surtidos_local ?? 0);
    const hasRows = colours.length > 0;
    if (!hasRows && surtidos <= 0) return '';

    const totalsBySize = {};
    sizes.forEach((sz) => { totalsBySize[sz] = 0; });

    let grandTotal = 0;
    const bodyRows = colours
      .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
      .map((colour) => {
        let rowTotal = 0;
        const sizeCells = sizes.map((sz) => {
          const raw = Number(quantities[colour]?.[sz] ?? 0);
          rowTotal += raw;
          totalsBySize[sz] = (totalsBySize[sz] || 0) + raw;
          return `<td class="history-side-cell" data-size="${esc(sz)}">${fmtInt(raw)}</td>`;
        }).join('');
        grandTotal += rowTotal;
        const swatchStyle = buildColourSwatchStyle(colour);
        return `
          <tr>
            <td class="history-side-cell history-side-colour">
              <div class="history-side-colour-pill">
                <span class="detail-colour-swatch" style="${swatchStyle}"></span>
                <span>${esc(colour)}</span>
              </div>
            </td>
            ${sizeCells}
            <td class="history-side-cell history-side-rowtotal">${fmtInt(rowTotal)}</td>
          </tr>`;
      }).join('');

    let surtidosRow = '';
    if (surtidos > 0) {
      grandTotal += surtidos;
      surtidosRow = `
        <tr class="history-side-surtidos">
          <td class="history-side-cell history-side-colour">Surtidos</td>
          ${sizes.map(() => '<td class="history-side-cell">—</td>').join('')}
          <td class="history-side-cell history-side-rowtotal">${fmtInt(surtidos)}</td>
        </tr>`;
    }

    const totalsRow = `
      <tr class="history-side-total-row">
        <th scope="row" class="history-side-total-label">Total ${esc(label)}</th>
        ${sizes.map((sz) => `<th class="history-side-cell">${fmtInt(totalsBySize[sz] || 0)}</th>`).join('')}
        <th class="history-side-cell history-side-grandtotal">${fmtInt(grandTotal)}</th>
      </tr>`;

    const sizeHeaders = sizes.map((sz) => `<th class="history-side-cell" scope="col">${esc(sz)}</th>`).join('');
    const bodyContent = bodyRows || `<tr><td class="history-side-empty-cell" colspan="${sizes.length + 2}">Sin talles registrados en este retiro.</td></tr>`;

    return `
      <article class="history-side-card" data-side="${esc(key)}">
        <header class="history-side-header">
          <div>
            <h3 class="history-side-title">${esc(label)}</h3>
            <p class="history-side-caption">Detalle de cantidades retiradas por color y talle</p>
          </div>
          <span class="history-side-total-indicator">${fmtInt(grandTotal)} retirados</span>
        </header>
        <div class="history-side-table-wrap">
          <table class="history-side-table">
            <thead>
              <tr>
                <th class="history-side-cell" scope="col">Color</th>
                ${sizeHeaders}
                <th class="history-side-cell" scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              ${bodyContent}
              ${surtidosRow}
            </tbody>
            <tfoot>
              ${totalsRow}
            </tfoot>
          </table>
        </div>
      </article>`;
  };

  const sections = [];
  const localSection = renderSideSection('Retiro Local', 'local', local);
  if (localSection) sections.push(localSection);
  const onlineSection = renderSideSection('Retiro Online', 'online', online);
  if (onlineSection) sections.push(onlineSection);
  const sectionsHtml = sections.length ? sections.join('') : '<div class="history-side-empty">No se registraron cantidades para este retiro.</div>';

  const createdAtDisplay = formatDateTime(createdAt);

  const localStatClass = ['history-detail-stat'];
  const onlineStatClass = ['history-detail-stat'];
  if ((preferSide || '').toLowerCase() === 'local') localStatClass.push('is-highlight');
  if ((preferSide || '').toLowerCase() === 'online') onlineStatClass.push('is-highlight');

  const metaHtml = metaBadges.length ? `<div class="history-detail-meta">${metaBadges.join('')}</div>` : '';
  const dateHtml = createdAtDisplay ? `<p class="history-detail-date">${createdAtDisplay}</p>` : '';

  ELS.modal.classList.remove('hidden');
  ELS.modalBody.innerHTML = `
    <div class="history-detail-card">
      <header class="history-detail-header">
        <div class="history-detail-headline">
          <span class="history-detail-side-pill">${esc(preferLabel)}</span>
          <h2 class="history-detail-title">${esc(item.name || 'Artículo sin nombre')}</h2>
          ${metaHtml}
          ${dateHtml}
        </div>
        <div class="history-detail-stats">
          <div class="${localStatClass.join(' ')}">
            <span class="history-detail-stat-label">Total Local</span>
            <span class="history-detail-stat-value">${fmtInt(totalLocal)}</span>
          </div>
          <div class="${onlineStatClass.join(' ')}">
            <span class="history-detail-stat-label">Total Online</span>
            <span class="history-detail-stat-value">${fmtInt(totalOnline)}</span>
          </div>
        </div>
        <button class="history-detail-close-icon" id="vh-close-x" aria-label="Cerrar">
          <svg class="w-5 h-5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
        </button>
      </header>
      <div class="history-detail-body">
        ${sectionsHtml}
      </div>
      <footer class="history-detail-actions">
        <button class="history-detail-close" id="vh-close">Cerrar</button>
      </footer>
    </div>`;

  const close = () => ELS.modal.classList.add('hidden');
  const btnClose = byId('vh-close');
  if (btnClose) btnClose.onclick = close;
  const btnCloseX = byId('vh-close-x');
  if (btnCloseX) btnCloseX.onclick = close;
}


async function deleteHistoryEntry(batchId) {
  showConfirm('Esto elimina el registro del historial (no modifica el stock). ¿Continuar?', async () => {
    const res = await fetch(`/api/history/${encodeURIComponent(batchId)}`, { method:'DELETE' });
    const data = await res.json();
    if (!res.ok) { showToast(data?.error || 'No se pudo eliminar','error'); return; }
    showToast('Registro eliminado','success');
    await loadHistory(1);
  });
}

/* =========================================================
 *                 Exportación a Google Sheets
 *   - Usa /api/export/sheets (POST)
 * ======================================================= */

async function exportToSheets(btn) {
  const original = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Exportando…';
  }
  try {
    const res = await fetch('/api/export/sheets', { method: 'POST' });
    const txt = await res.text();
    if (!res.ok) throw new Error(txt || 'Error al exportar');
    showToast('Exportado a Google Sheets ✅','success');
  } catch (e) {
    showToast('No se pudo exportar: ' + e.message,'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = original || 'Exportar a Sheets';
    }
  }
}

/* =========================================================
 *                 Listeners iniciales
 * ======================================================= */

function bindEvents() {
  if (ELS.searchInput) {
    ELS.searchInput.addEventListener('input', e => applyFilter(e.target.value));
  }
  // segmentado Local/Online
  if (ELS.segLocal)  ELS.segLocal.addEventListener('click',  () => setSide('local'));
  if (ELS.segOnline) ELS.segOnline.addEventListener('click', () => setSide('online'));
  // Expuesto para el drawer: setea filtro Repo/Stock
  window.__setRepoFilter = function(mode){
    STATE.filterRepoOnly = (mode === 'repo');
    updateActiveFilterUI();
    renderItems();
  }
  updateActiveFilterUI();
  // KPI cards como filtros
  if (ELS.kpiCardStock)  ELS.kpiCardStock.addEventListener('click', () => { window.__setRepoFilter('all'); });
  if (ELS.kpiCardRepo)   ELS.kpiCardRepo.addEventListener('click',  () => { window.__setRepoFilter('repo'); });
  if (ELS.kpiCardRet)    ELS.kpiCardRet.addEventListener('click',   () => { showHistory(1, STATE.currentSide); });

  // Ordenar por (popover simple)
  const orderBtn = document.getElementById('orderByBtn');
  const orderMenu = document.getElementById('orderMenu');
  if (orderBtn && orderMenu) {
    const hide = (ev) => { if (!orderMenu.contains(ev.target) && ev.target !== orderBtn) orderMenu.classList.add('hidden'); };
    orderBtn.addEventListener('click', (e)=>{
      e.preventDefault();
      orderMenu.classList.toggle('hidden');
    });
    const updateOrderMenuVisual = () => {
      orderMenu.querySelectorAll('button[data-sort]').forEach(btn => {
        const isActive = (btn.getAttribute('data-sort') || 'name') === STATE.sort
          && (btn.getAttribute('data-dir') || 'asc') === STATE.dir;
        btn.setAttribute('aria-pressed', String(isActive));
        btn.classList.toggle('is-active', isActive);
      });
    };
    updateOrderMenuVisual();
    orderMenu.querySelectorAll('button[data-sort]').forEach(b=>{
      b.addEventListener('click', ()=>{
        const nextSort = b.getAttribute('data-sort') || 'name';
        const nextDir  = b.getAttribute('data-dir')  || 'asc';
        const changed = nextSort !== STATE.sort || nextDir !== STATE.dir;
        STATE.sort = nextSort;
        STATE.dir  = nextDir;
        sessionStorage.removeItem('dashboard_cache_v1');
        sortStateCollections();
        refreshFilteredAfterSort();
        updateOrderMenuVisual();
        orderMenu.classList.add('hidden');
        if (changed) {
          loadDashboard(true).catch(()=>{});
        }
      });
    });
    document.addEventListener('click', hide);
  }

  if (ELS.historyDatePicker && ELS.historyDateBtn) {
    const menu = document.createElement('div');
    menu.className = 'history-date-menu hidden';
    HISTORY_RANGE_KEYS.forEach((key) => {
      const meta = computeHistoryRangeMeta(key);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-range', key);
      btn.setAttribute('aria-pressed', 'false');
      const helperText = meta.helper || (meta.key === 'all' ? 'Mostrar todo' : '');
      btn.innerHTML = `<span>${meta.menuLabel}</span><span data-range-helper class="text-xs">${helperText}</span>`;
      btn.addEventListener('click', () => {
        menu.classList.add('hidden');
        ELS.historyDateBtn.setAttribute('aria-expanded', 'false');
        applyHistoryDateRange(key);
      });
      menu.appendChild(btn);
    });
    ELS.historyDatePicker.appendChild(menu);
    ELS.historyDateMenu = menu;
    updateHistoryDateMenuActive(STATE.historyDateRange);

    const toggleMenu = (ev) => {
      ev.preventDefault();
      const willOpen = menu.classList.contains('hidden');
      if (willOpen) {
        updateHistoryDateMenuActive(STATE.historyDateRange);
      }
      menu.classList.toggle('hidden');
      ELS.historyDateBtn.setAttribute('aria-expanded', String(!menu.classList.contains('hidden')));
    };

    const handleDocumentClick = (ev) => {
      if (!ELS.historyDatePicker?.contains(ev.target)) {
        menu.classList.add('hidden');
        ELS.historyDateBtn.setAttribute('aria-expanded', 'false');
      }
    };

    ELS.historyDateBtn.addEventListener('click', toggleMenu);
    document.addEventListener('click', handleDocumentClick);
  }

  // Exponer export para el menú
  window.__exportToSheets = () => {
    const btn = document.createElement('button'); // dummy para mantener la UX interna
    exportToSheets(btn).catch(()=>{});
  };
  // cerrar modal al click fuera (si ya lo tenías en tu HTML, puedes omitir)
  if (ELS.modal) {
    ELS.modal.addEventListener('click', (e) => {
      if (e.target === ELS.modal) ELS.modal.classList.add('hidden');
    });
  }
  
  const weeklyBtn = document.getElementById('btn-weekly');
  if (weeklyBtn) weeklyBtn.addEventListener('click', () => { window.location.href = '/weekly.html'; });

  
  // Navegar a la página de alta cuando se pulsa "Añadir Artículo"
  const addBtn = document.getElementById('btn-add');
  if (addBtn) {
    addBtn.addEventListener('click', () => {
      window.location.href = '/add.html';
    });
  }

  // <<< NUEVO: botón Exportar a Sheets >>>
  const exportBtn = document.getElementById('btnExportSheets');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => exportToSheets(exportBtn));
  }

  if (ELS.historyDateBtn) {
    updateHistoryDateButtonUI(computeHistoryRangeMeta(STATE.historyDateRange));
  }
}

/* =========================================================
 *                     Inicializar
 * ======================================================= */
(async function init() {
  bindEvents();
  // Hidratar al instante desde cache si existe (sin placeholders)
  const fresh = hydrateDashboardFromCache();
  if (fresh) {
    // refresco en segundo plano para asegurar datos al día
    loadDashboard(true).catch(()=>{});
    prefetchHistoryCacheForSide('local');
    prefetchHistoryCacheForSide('online');
  } else {
    await loadDashboard();
    prefetchHistoryCacheForSide('local');
    prefetchHistoryCacheForSide('online');
  }
})();

function hydrateDashboardFromCache() {
  try {
    const raw = sessionStorage.getItem('dashboard_cache_v1');
    if (!raw) return false;
    const obj = JSON.parse(raw);
    if (!obj || !Array.isArray(obj.items) || obj.items.length === 0) return false;
    const TTL = (typeof CACHE_TTL_MS === 'number') ? CACHE_TTL_MS : 120000;
    const fresh = (Date.now() - (obj.ts || 0)) < TTL;
    STATE.allItems = obj.items;
    STATE.filtered = obj.items.slice();
    if (typeof sortStateCollections === 'function') sortStateCollections();
    STATE.hydratedFromCache = true;
    if (typeof updateKPIs === 'function') updateKPIs();
    if (STATE.searchTerm) { if (typeof applyFilter === 'function') applyFilter(STATE.searchTerm, { skipUpdateSearch: true }); }
    else { if (typeof renderItems === 'function') renderItems(); }
    return fresh;
  } catch { return false; }
}

function prefetchHistoryCacheForSide(side) {
  if (!isDefaultHistoryRange()) return;
  (async () => {
    try {
      const query = buildHistoryQuery(1, side);
      const res = await fetch(`/api/history?${query}`);
      const data = await res.json();
      if (res.ok) sessionStorage.setItem(historyCacheKey(side, 1), JSON.stringify({ ts:Date.now(), data }));
    } catch {}
  })();
}
