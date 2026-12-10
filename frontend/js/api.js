/**
 * Cliente HTTP centralizado para la API REST (/api/*).
 * Garantiza envío de token Bearer y manejo uniforme de { ok, data, error }.
 */

const TOKEN_STORAGE_KEY = 'pedidos_comida_token';

export function getToken() {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export async function apiRequest(path, options = {}) {
  const { method = 'GET', body = null, skipAuth = false } = options;
  const headers = { 'Accept': 'application/json' };

  if (!skipAuth) {
    const token = getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  let payload = undefined;
  if (body !== null) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const response = await fetch(path, { method, headers, body: payload });
  let json = null;
  try {
    json = await response.json();
  } catch {
    throw new Error(`Respuesta inválida del servidor (HTTP ${response.status}).`);
  }

  if (!response.ok || !json || json.ok !== true) {
    const message = json?.error?.message || `Error HTTP ${response.status}`;
    const err = new Error(message);
    err.status = response.status;
    err.code = json?.error?.code || 'API_ERROR';
    if (response.status === 401 && !skipAuth) {
      window.dispatchEvent(new CustomEvent('auth:expired'));
    }
    throw err;
  }

  return json.data;
}

export const api = {
  // Autenticación
  login: (username, password) => apiRequest('/api/auth/login', { method: 'POST', body: { username, password }, skipAuth: true }),
  me: () => apiRequest('/api/auth/me'),
  logout: () => apiRequest('/api/auth/logout', { method: 'POST' }),

  // KPIs y Pedidos
  getKpis: () => apiRequest('/api/kpis'),
  listOrders: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return apiRequest(`/api/pedidos${qs ? `?${qs}` : ''}`);
  },
  getOrder: (id) => apiRequest(`/api/pedidos/${id}`),
  createOrder: (payload) => apiRequest('/api/pedidos', { method: 'POST', body: payload }),
  changeOrderStatus: (id, estado) => apiRequest(`/api/pedidos/${id}/estado`, { method: 'PATCH', body: { estado } }),
  assignDriver: (id, id_repartidor, marcar_ocupado = true) =>
    apiRequest(`/api/pedidos/${id}/asignar-repartidor`, { method: 'PATCH', body: { id_repartidor, marcar_ocupado } }),
  confirmDelivery: (id, payload = {}) =>
    apiRequest(`/api/pedidos/${id}/entregar`, { method: 'PATCH', body: payload }),

  // Clientes
  lookupClientByPhone: (telefono) => apiRequest(`/api/clientes?telefono=${encodeURIComponent(telefono)}`),
  listClients: (q = '') => apiRequest(`/api/clientes${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  getClient: (id) => apiRequest(`/api/clientes/${id}`),
  createClient: (data) => apiRequest('/api/clientes', { method: 'POST', body: data }),
  updateClient: (id, data) => apiRequest(`/api/clientes/${id}`, { method: 'PUT', body: data }),

  // Productos
  listProducts: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return apiRequest(`/api/productos${qs ? `?${qs}` : ''}`);
  },
  createProduct: (data) => apiRequest('/api/productos', { method: 'POST', body: data }),
  updateProduct: (id, data) => apiRequest(`/api/productos/${id}`, { method: 'PUT', body: data }),
  toggleProduct: (id, disponible) => apiRequest(`/api/productos/${id}/disponibilidad`, { method: 'PATCH', body: { disponible } }),

  // Zonas
  listZones: () => apiRequest('/api/zonas'),
  createZone: (data) => apiRequest('/api/zonas', { method: 'POST', body: data }),
  updateZone: (id, data) => apiRequest(`/api/zonas/${id}`, { method: 'PUT', body: data }),
  deleteZone: (id) => apiRequest(`/api/zonas/${id}`, { method: 'DELETE' }),

  // Repartidores
  listDrivers: (onlyAvailable = false) => apiRequest(`/api/repartidores${onlyAvailable ? '?disponible=1' : ''}`),
  createDriver: (data) => apiRequest('/api/repartidores', { method: 'POST', body: data }),
  updateDriver: (id, data) => apiRequest(`/api/repartidores/${id}`, { method: 'PUT', body: data }),
  toggleDriver: (id, disponible) => apiRequest(`/api/repartidores/${id}/disponibilidad`, { method: 'PATCH', body: { disponible } }),

  // Usuarios (Admin)
  listUsers: () => apiRequest('/api/usuarios'),
  createUser: (data) => apiRequest('/api/usuarios', { method: 'POST', body: data }),
  toggleUser: (id, activo) => apiRequest(`/api/usuarios/${id}/estado`, { method: 'PATCH', body: { activo } }),

  // Reportes
  getReportSummary: (desde, hasta) =>
    apiRequest(`/api/reportes/resumen?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`),
  downloadReportCsv: async (desde, hasta, tipo = 'historial') => {
    const token = getToken();
    const url = `/api/reportes/exportar-csv?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}&tipo=${encodeURIComponent(tipo)}`;
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      let msg = `Error al exportar CSV (HTTP ${res.status})`;
      try {
        const j = await res.json();
        if (j?.error?.message) msg = j.error.message;
      } catch { /* noop */ }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = `pedidos_comida_${tipo}_${desde}_a_${hasta}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
    return a.download;
  },
};
