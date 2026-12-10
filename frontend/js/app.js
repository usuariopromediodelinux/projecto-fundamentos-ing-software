import { api, getToken, setToken } from './api.js';
import { store, hasRole } from './state.js';
import { money, showToast, closeModal } from './utils.js';
import { renderDispatchView } from './views/dispatchView.js';
import { renderQuickOrderView } from './views/quickOrderView.js';
import { renderKdsView } from './views/kdsView.js';
import { renderDriversView } from './views/driversView.js';
import { renderCatalogView } from './views/catalogView.js';
import { renderCustomersView } from './views/customersView.js';
import { renderReportsView } from './views/reportsView.js';

let pollingTimer = null;

const loginScreen = document.getElementById('login-screen');
const appShell = document.getElementById('app-shell');
const viewContainer = document.getElementById('view-container');

function showLogin(errorMsg = '') {
  stopPolling();
  store.user = null;
  appShell.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  const errEl = document.getElementById('login-error');
  if (errorMsg) {
    errEl.textContent = errorMsg;
    errEl.classList.remove('hidden');
  } else {
    errEl.classList.add('hidden');
  }
}

function showApp() {
  loginScreen.classList.add('hidden');
  appShell.classList.remove('hidden');

  // Identidad de usuario en barra lateral
  const initials = store.user.nombre
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');
  document.getElementById('user-avatar').textContent = initials || 'US';
  document.getElementById('user-name').textContent = store.user.nombre;
  document.getElementById('user-role').textContent = store.user.rol;

  // Filtrar navegación según RBAC
  document.querySelectorAll('#sidebar-nav .nav-item').forEach((btn) => {
    const allowed = (btn.dataset.roles || '').split(',');
    if (allowed.includes(store.user.rol)) {
      btn.classList.remove('hidden');
    } else {
      btn.classList.add('hidden');
    }
  });

  const quickNewBtn = document.getElementById('btn-quick-new');
  if (quickNewBtn) {
    quickNewBtn.classList.toggle('hidden', !hasRole('ADMIN', 'ENCARGADO'));
  }

  // Vista inicial según rol (Cocina entra directo al KDS)
  const initialView = store.user.rol === 'COCINA' ? 'cocina' : 'despacho';
  navigateTo(initialView);
  startPolling();
}

async function refreshKpis() {
  if (!store.user) return;
  try {
    const kpis = await api.getKpis();
    store.kpis = kpis;
    document.getElementById('kpi-pendientes').textContent = String(kpis.pendientes);
    document.getElementById('kpi-en-preparacion').textContent = String(kpis.en_preparacion);
    document.getElementById('kpi-listos-camino').textContent = String(kpis.listos_en_camino);
    document.getElementById('kpi-entregados-hoy').textContent = String(kpis.entregados_hoy);
    document.getElementById('kpi-ventas-hoy').textContent = money(kpis.ventas_hoy);
  } catch {
    // Error silencioso en refresco en segundo plano
  }
}

async function renderCurrentView() {
  if (!store.user) return;
  try {
    switch (store.currentView) {
      case 'despacho':
        await renderDispatchView(viewContainer, refreshAll);
        break;
      case 'nuevo-pedido':
        await renderQuickOrderView(viewContainer, refreshAll, navigateTo);
        break;
      case 'cocina':
        await renderKdsView(viewContainer, refreshAll);
        break;
      case 'repartidores':
        await renderDriversView(viewContainer, refreshAll);
        break;
      case 'catalogo':
        await renderCatalogView(viewContainer, refreshAll);
        break;
      case 'clientes':
        await renderCustomersView(viewContainer, refreshAll, navigateTo);
        break;
      case 'reportes':
        await renderReportsView(viewContainer);
        break;
      default:
        await renderDispatchView(viewContainer, refreshAll);
    }
  } catch (err) {
    showToast(err.message || 'Error al cargar la vista.', 'error');
  }
}

async function refreshAll() {
  await Promise.all([refreshKpis(), renderCurrentView()]);
}

export function navigateTo(view) {
  store.currentView = view;
  document.querySelectorAll('#sidebar-nav .nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  refreshAll();
}

function startPolling() {
  stopPolling();
  pollingTimer = setInterval(async () => {
    if (!store.user || document.hidden) return;
    await refreshKpis();
    // Auto-refresca vistas operativas en tiempo real sin interrumpir formularios en edición
    if (['despacho', 'cocina', 'repartidores'].includes(store.currentView)) {
      const activeEl = document.activeElement;
      const isTyping = activeEl && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName);
      const modalOpen = !document.getElementById('modal-backdrop').classList.contains('hidden');
      if (!isTyping && !modalOpen) {
        await renderCurrentView();
      }
    }
  }, 10000);
}

function stopPolling() {
  if (pollingTimer) {
    clearInterval(pollingTimer);
    pollingTimer = null;
  }
}

// Eventos globales
function bindGlobalEvents() {
  // Login form
  document.getElementById('login-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const userInp = document.getElementById('login-username');
    const passInp = document.getElementById('login-password');
    const errEl = document.getElementById('login-error');
    const submitBtn = document.getElementById('login-submit');

    errEl.classList.add('hidden');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Verificando...';

    try {
      const data = await api.login(userInp.value.trim(), passInp.value);
      setToken(data.token);
      store.user = data.usuario;
      showToast(`Bienvenido, ${data.usuario.nombre}`, 'success');
      showApp();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Iniciar Sesión';
    }
  });

  // Botones de acceso rápido demo
  document.querySelectorAll('[data-demo-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('login-username').value = btn.dataset.demoUser;
      document.getElementById('login-password').value = btn.dataset.demoPass;
      document.getElementById('login-form').requestSubmit();
    });
  });

  // Navegación barra lateral
  document.querySelectorAll('#sidebar-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => navigateTo(btn.dataset.view));
  });

  // Clic en tarjetas KPI filtra el tablero de despacho
  document.querySelectorAll('#kpi-strip .kpi-card[data-kpi-filter]').forEach((card) => {
    card.addEventListener('click', () => {
      const filter = card.dataset.kpiFilter;
      store.dispatch.filter = filter.includes(',') ? 'ACTIVOS' : filter;
      store.dispatch.selectedOrderId = null;
      navigateTo('despacho');
    });
  });

  // Botones topbar
  document.getElementById('btn-refresh-now').addEventListener('click', () => {
    refreshAll();
    showToast('Tablero actualizado.', 'info');
  });

  document.getElementById('btn-quick-new').addEventListener('click', () => {
    if (hasRole('ADMIN', 'ENCARGADO')) navigateTo('nuevo-pedido');
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    try { await api.logout(); } catch { /* noop */ }
    setToken(null);
    showLogin();
  });

  // Modal close
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });

  // Atajos de teclado (Alt+N -> Nuevo Pedido Rápido, Escape -> cerrar modal)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
    if (e.altKey && (e.key === 'n' || e.key === 'N') && hasRole('ADMIN', 'ENCARGADO')) {
      e.preventDefault();
      navigateTo('nuevo-pedido');
    }
  });

  // Sesión expirada (401)
  window.addEventListener('auth:expired', () => {
    setToken(null);
    showLogin('Tu sesión expiró. Inicia sesión nuevamente.');
  });
}

async function bootstrap() {
  bindGlobalEvents();
  const token = getToken();
  if (!token) {
    showLogin();
    return;
  }
  try {
    const data = await api.me();
    store.user = data.usuario;
    showApp();
  } catch {
    setToken(null);
    showLogin();
  }
}

bootstrap();
