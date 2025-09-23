// ui.js — navegación y tema compartidos
(function(){
  const drawer = document.getElementById('drawer');
  const backdrop = document.getElementById('backdrop');
  const btnMenu = document.getElementById('btn-menu');
  const closeDrawerBtn = document.getElementById('btn-close-drawer');
  const modeToggle = document.getElementById('mode-toggle');
  const modeDisplay = document.getElementById('mode-display');
  const modeLabel = document.getElementById('mode-label');
  const iconSun = document.getElementById('icon-mode-sun');
  const iconMoon = document.getElementById('icon-mode-moon');
  const inlineThemeBtn = null;
  const stockTitle = document.getElementById('kpi-title-stock');

  function openDrawer(){ drawer?.classList.remove('hidden'); backdrop?.classList.remove('hidden'); }
  function closeDrawer(){ drawer?.classList.add('hidden'); backdrop?.classList.add('hidden'); }
  btnMenu?.addEventListener('click', openDrawer);
  closeDrawerBtn?.addEventListener('click', closeDrawer);
  backdrop?.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (ev)=>{ if (ev.key === 'Escape') closeDrawer(); });

  drawer?.addEventListener('click', (e)=>{
    const actionLink = e.target.closest('[data-action]');
    if (!actionLink) {
      const simpleLink = e.target.closest('a[href]');
      if (simpleLink) closeDrawer();
      return;
    }
    if (actionLink.matches('[data-action="history"]')) {
      e.preventDefault();
      if (typeof window.showHistory === 'function') window.showHistory(1);
      if (typeof window.__setActiveMenu === 'function') window.__setActiveMenu('history');
      closeDrawer();
      return;
    }
    if (actionLink.matches('[data-action="export"]')) {
      e.preventDefault();
      if (typeof window.__exportToSheets === 'function') window.__exportToSheets();
      closeDrawer();
      return;
    }
  });

  const navLinks = drawer ? Array.from(drawer.querySelectorAll('.menu-link')) : [];

  function setActiveMenu(section) {
    navLinks.forEach((link) => {
      const target = link.dataset.section || '';
      const isActive = !!section && target === section;
      link.classList.toggle('menu-link-active', isActive);
      link.classList.toggle('font-semibold', isActive);
      if (isActive) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    });
  }

  function initActiveMenuFromLocation() {
    const path = (window.location?.pathname || '/').replace(/\\+/g, '/');
    if (path === '/' || path === '/index.html') {
      setActiveMenu('home');
    } else if (path.endsWith('/weekly.html')) {
      setActiveMenu('weekly');
    } else if (path.endsWith('/add.html')) {
      setActiveMenu('add');
    } else {
      setActiveMenu(null);
    }
  }

  initActiveMenuFromLocation();
  window.__setActiveMenu = setActiveMenu;

  // Tema (dark/light) persistente
  const THEMES = { dark: 'dark', light: 'light' };

  const root = document.documentElement;
  const body = document.body;

  function applyTheme(theme) {
    const isDark = theme === THEMES.dark;
    if (isDark) {
      root.classList.add('dark');
      body?.classList.add('dark');
    } else {
      root.classList.remove('dark');
      body?.classList.remove('dark');
    }
    if (root?.style) root.style.colorScheme = isDark ? 'dark' : 'light';
    if (root) root.dataset.theme = isDark ? 'dark' : 'light';
    if (body) {
      body.dataset.theme = isDark ? 'dark' : 'light';
      if (body.style) {
        body.style.backgroundColor = '';
        body.style.color = '';
      }
    }
    if (modeToggle) modeToggle.checked = isDark;
    if (modeLabel) modeLabel.textContent = isDark ? 'Modo Oscuro' : 'Modo Claro';
    if (modeDisplay) modeDisplay.setAttribute('aria-pressed', String(isDark));
    if (iconSun && iconMoon) {
      iconSun.classList.toggle('hidden', isDark);
      iconMoon.classList.toggle('hidden', !isDark);
    }
  }

  function storedTheme() {
    const stored = localStorage.getItem('theme');
    if (stored === THEMES.dark || stored === THEMES.light) return stored;
    return null;
  }

  function setTheme(theme) {
    const next = theme === THEMES.dark ? THEMES.dark : THEMES.light;
    localStorage.setItem('theme', next);
    applyTheme(next);
  }

  function toggleTheme() {
    const current = storedTheme() ?? (root.classList.contains('dark') ? THEMES.dark : THEMES.light);
    const next = current === THEMES.dark ? THEMES.light : THEMES.dark;
    setTheme(next);
  }

  modeToggle?.addEventListener('change', () => {
    setTheme(modeToggle.checked ? THEMES.dark : THEMES.light);
  });

  modeDisplay?.addEventListener('click', (ev) => {
    ev.preventDefault();
    toggleTheme();
  });

  // Reservado para botones inline en otras vistas (actualmente sin soporte)

  const initial = storedTheme() ?? THEMES.light;
  setTheme(initial);

  window.__setTheme = setTheme;
  window.__toggleTheme = toggleTheme;

  // Exponer helper para actualizar título de KPI de lado
  window.__updateKpiSideTitle = function(){
    if (stockTitle) stockTitle.textContent = 'Stock';
  }
})();
