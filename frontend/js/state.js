/**
 * Estado global liviano de la SPA.
 */
export const store = {
  user: null,
  currentView: 'despacho',
  kpis: {
    pendientes: 0,
    en_preparacion: 0,
    listos_en_camino: 0,
    entregados_hoy: 0,
    ventas_hoy: '0.00',
  },
  // Estado persistente entre refrescos del tablero de despacho
  dispatch: {
    filter: 'ACTIVOS',
    search: '',
    selectedOrderId: null,
  },
  // Cliente preseleccionado cuando se salta desde "Clientes -> Nuevo Pedido"
  preselectedClient: null,
  // Catálogos en caché
  zones: [],
  products: [],
  drivers: [],
};

export function hasRole(...roles) {
  return store.user && roles.includes(store.user.rol);
}
