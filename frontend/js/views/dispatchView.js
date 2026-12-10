import { api } from '../api.js';
import { store, hasRole } from '../state.js';
import {
  esc,
  money,
  statusLabel,
  paymentStatusBadge,
  formatTime,
  elapsedMinutes,
  todayISO,
  whatsAppLink,
  googleMapsLink,
  buildWhatsAppTicket,
  showToast,
  openModal,
} from '../utils.js';
import { downloadCsv, openPrintPreviewModal } from '../printExport.js';

const FILTER_OPTIONS = [
  { key: 'ACTIVOS', label: 'Activos' },
  { key: 'PENDIENTE', label: 'Pendientes' },
  { key: 'EN_PREPARACION', label: 'Cocina' },
  { key: 'LISTO', label: 'Listos' },
  { key: 'EN_CAMINO', label: 'En Camino' },
  { key: 'ENTREGADO', label: 'Entregados' },
  { key: 'CANCELADO', label: 'Cancelados' },
  { key: 'TODOS', label: 'Todos' },
];

export function openDeliveryConfirmModal(order, onSuccess) {
  const pago = order.pago || { metodo_pago: 'EFECTIVO', monto_recibido: order.total, estado_pago: 'PENDIENTE' };
  const initialReceived = Number(pago.monto_recibido) > 0 ? Number(pago.monto_recibido).toFixed(2) : Number(order.total).toFixed(2);

  const html = `
    <form id="confirm-delivery-form">
      <div class="info-box mb-2">
        <div><strong>Pedido #${order.id_pedido}</strong> — ${esc(order.cliente.nombre)}</div>
        <div class="text-secondary mt-1">${esc(order.cliente.direccion)} (${esc(order.cliente.nombre_zona)})</div>
        <div class="mt-1 fw-700 tabular">Total a liquidar: ${money(order.total)}</div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label for="deliv-method">Método de pago</label>
          <select id="deliv-method" name="metodo_pago">
            <option value="EFECTIVO" ${pago.metodo_pago === 'EFECTIVO' ? 'selected' : ''}>Efectivo</option>
            <option value="TRANSFERENCIA" ${pago.metodo_pago === 'TRANSFERENCIA' ? 'selected' : ''}>Transferencia</option>
            <option value="TARJETA" ${pago.metodo_pago === 'TARJETA' ? 'selected' : ''}>Tarjeta</option>
          </select>
        </div>
        <div class="form-group">
          <label for="deliv-amount">Monto recibido ($)</label>
          <input id="deliv-amount" name="monto_recibido" type="number" step="0.01" min="0" value="${initialReceived}" required />
        </div>
      </div>

      <div id="deliv-change-preview" class="change-box"></div>

      <div class="action-bar mt-3">
        <button type="submit" class="btn btn-success btn-lg btn-block">Confirmar Entrega y Pago</button>
      </div>
    </form>
  `;

  openModal(`Confirmar Entrega — Pedido #${order.id_pedido}`, html, (bodyEl, close) => {
    const form = bodyEl.querySelector('#confirm-delivery-form');
    const methodSel = bodyEl.querySelector('#deliv-method');
    const amountInp = bodyEl.querySelector('#deliv-amount');
    const changeBox = bodyEl.querySelector('#deliv-change-preview');
    const totalNum = Number(order.total);

    const updatePreview = () => {
      const m = methodSel.value;
      if (m !== 'EFECTIVO') {
        amountInp.value = totalNum.toFixed(2);
        changeBox.className = 'change-box';
        changeBox.innerHTML = `<span>Liquidación exacta (${esc(m)})</span><span>Cambio: $0.00</span>`;
        return;
      }
      const rec = Number(amountInp.value || 0);
      const diff = rec - totalNum;
      if (diff < -0.001) {
        changeBox.className = 'change-box insufficient';
        changeBox.innerHTML = `<span>Faltan ${money(Math.abs(diff))}</span><span>Insuficiente</span>`;
      } else {
        changeBox.className = 'change-box';
        changeBox.innerHTML = `<span>Cambio a entregar</span><span class="tabular">${money(Math.max(0, diff))}</span>`;
      }
    };

    methodSel.addEventListener('change', updatePreview);
    amountInp.addEventListener('input', updatePreview);
    updatePreview();

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await api.confirmDelivery(order.id_pedido, {
          metodo_pago: methodSel.value,
          monto_recibido: Number(amountInp.value || 0),
        });
        showToast(`Pedido #${order.id_pedido} entregado y pago liquidado.`, 'success');
        close();
        if (onSuccess) await onSuccess();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

export async function renderDispatchView(container, refreshApp) {
  const params = {};
  if (store.dispatch.filter === 'ACTIVOS') {
    params.vista = 'activos';
  } else if (store.dispatch.filter !== 'TODOS') {
    params.estado = store.dispatch.filter;
  }
  if (store.dispatch.search.trim()) {
    params.q = store.dispatch.search.trim();
  }

  const [orders, availableDrivers] = await Promise.all([
    api.listOrders(params),
    hasRole('ADMIN', 'ENCARGADO') ? api.listDrivers(true) : Promise.resolve([]),
  ]);

  let selectedOrder = orders.find((o) => o.id_pedido === store.dispatch.selectedOrderId) || orders[0] || null;
  if (selectedOrder) {
    store.dispatch.selectedOrderId = selectedOrder.id_pedido;
  }

  container.innerHTML = `
    <div class="dispatch-layout">
      <!-- Cola de Pedidos (Izquierda) -->
      <section class="dispatch-queue">
        <div class="queue-toolbar">
          <div style="display:flex;gap:6px;align-items:center;">
            <input id="dispatch-search" type="search" placeholder="Buscar por #pedido, cliente, WhatsApp o dirección..." value="${esc(store.dispatch.search)}" />
            <button type="button" id="dispatch-export-csv" class="btn btn-ghost btn-sm" title="Exportar cola filtrada a CSV">CSV</button>
          </div>
          <div class="filter-pills">
            ${FILTER_OPTIONS.map((f) => `
              <button type="button" class="pill-btn ${store.dispatch.filter === f.key ? 'active' : ''}" data-filter="${f.key}">
                ${esc(f.label)}
              </button>
            `).join('')}
          </div>
        </div>
        <div id="dispatch-queue-list" class="queue-list">
          ${orders.length === 0 ? `
            <div class="empty-state">
              <div>No hay pedidos en este filtro.</div>
            </div>
          ` : orders.map((o) => `
            <div class="order-row-card st-${esc(o.estado)} ${selectedOrder && selectedOrder.id_pedido === o.id_pedido ? 'selected' : ''}" data-order-id="${o.id_pedido}">
              <div class="order-row-top">
                <span class="order-id-label tabular">#${o.id_pedido}</span>
                <span class="badge badge-${esc(o.estado)}">${esc(statusLabel(o.estado))}</span>
              </div>
              <div class="order-row-mid">
                <span class="order-row-client">${esc(o.cliente.nombre)}</span>
                <span class="order-row-total">${money(o.total)}</span>
              </div>
              <div class="order-row-meta">
                <span>${esc(o.cliente.nombre_zona)} · ${o.items.reduce((a, i) => a + i.cantidad, 0)} art.</span>
                <span>${formatTime(o.fecha_hora)} (${elapsedMinutes(o.fecha_hora)})</span>
              </div>
              ${o.repartidor ? `<div class="order-row-meta"><span>Repartidor: ${esc(o.repartidor.nombre)}</span><span>${esc(o.pago?.metodo_pago || '')}</span></div>` : ''}
            </div>
          `).join('')}
        </div>
      </section>

      <!-- Drawer de Detalle y Despacho (Derecha) -->
      <section class="dispatch-drawer" id="dispatch-drawer">
        ${renderDrawerContent(selectedOrder, availableDrivers)}
      </section>
    </div>
  `;

  // Eventos de búsqueda y filtros
  const searchInp = container.querySelector('#dispatch-search');
  let searchTimer = null;
  searchInp.addEventListener('input', () => {
    store.dispatch.search = searchInp.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => renderDispatchView(container, refreshApp), 250);
  });

  const exportCsvBtn = container.querySelector('#dispatch-export-csv');
  if (exportCsvBtn) {
    exportCsvBtn.addEventListener('click', () => {
      if (orders.length === 0) {
        showToast('No hay pedidos en la vista actual para exportar.', 'info');
        return;
      }
      downloadCsv(
        `despacho_${store.dispatch.filter.toLowerCase()}_${todayISO()}.csv`,
        ['ID Pedido', 'Fecha y Hora', 'Estado', 'Cliente', 'Teléfono', 'Dirección', 'Zona', 'Repartidor', 'Método Pago', 'Estado Pago', 'Subtotal', 'Envío', 'Total'],
        orders.map((o) => [
          o.id_pedido,
          o.fecha_hora,
          o.estado,
          o.cliente.nombre,
          o.cliente.telefono,
          o.cliente.direccion,
          o.cliente.nombre_zona,
          o.repartidor?.nombre || '',
          o.pago?.metodo_pago || '',
          o.pago?.estado_pago || '',
          o.subtotal,
          o.costo_envio,
          o.total,
        ])
      );
    });
  }

  container.querySelectorAll('.pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.dispatch.filter = btn.dataset.filter;
      store.dispatch.selectedOrderId = null;
      renderDispatchView(container, refreshApp);
    });
  });

  container.querySelectorAll('.order-row-card').forEach((card) => {
    card.addEventListener('click', () => {
      store.dispatch.selectedOrderId = Number(card.dataset.orderId);
      renderDispatchView(container, refreshApp);
    });
  });

  if (selectedOrder) {
    bindDrawerEvents(container, selectedOrder, refreshApp);
  }
}

function renderDrawerContent(order, availableDrivers) {
  if (!order) {
    return `
      <div class="empty-state" style="margin:auto;">
        <h3>Selecciona un pedido de la cola</h3>
        <p>Aquí verás los datos del cliente, enlaces rápidos a WhatsApp y Maps, desglose del pedido y asignación de repartidor.</p>
      </div>
    `;
  }

  const canManage = hasRole('ADMIN', 'ENCARGADO');
  const ticketText = buildWhatsAppTicket(order);
  const waHref = whatsAppLink(order.cliente.telefono, ticketText);
  const mapsHref = googleMapsLink(order.cliente.direccion, order.cliente.nombre_zona);

  return `
    <div class="drawer-header">
      <div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <h2 style="margin:0;" class="tabular">Pedido #${order.id_pedido}</h2>
          <span class="badge badge-${esc(order.estado)}">${esc(statusLabel(order.estado))}</span>
          ${paymentStatusBadge(order.pago)}
        </div>
        <div class="text-muted mt-1">
          Registrado a las ${formatTime(order.fecha_hora)} (${elapsedMinutes(order.fecha_hora)}) por ${esc(order.usuario.nombre)}
        </div>
      </div>
      <div style="text-align:right;">
        <div class="text-muted" style="font-size:11.5px;text-transform:uppercase;font-weight:700;">Total Final</div>
        <div style="font-size:24px;font-weight:800;" class="tabular">${money(order.total)}</div>
      </div>
    </div>

    <div class="drawer-body">
      <div class="info-grid">
        <div class="info-box">
          <h4>Cliente y WhatsApp</h4>
          <div class="fw-700" style="font-size:15px;">${esc(order.cliente.nombre)}</div>
          <div class="text-secondary mt-1 tabular">Tel: ${esc(order.cliente.telefono)}</div>
          <div class="quick-links">
            <a href="${esc(waHref)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">WhatsApp</a>
            <button type="button" id="btn-copy-ticket" class="btn btn-ghost btn-sm">Copiar Ticket</button>
            <button type="button" id="btn-print-receipt" class="btn btn-ghost btn-sm">Imprimir Ticket</button>
            <button type="button" id="btn-print-kitchen" class="btn btn-ghost btn-sm">Comanda Cocina</button>
          </div>
        </div>

        <div class="info-box">
          <h4>Dirección de Entrega</h4>
          <div class="fw-600">${esc(order.cliente.direccion)}</div>
          <div class="text-secondary mt-1">Zona: <strong>${esc(order.cliente.nombre_zona)}</strong> (${money(order.costo_envio)})</div>
          ${order.cliente.referencias ? `<div class="text-muted mt-1">Ref: ${esc(order.cliente.referencias)}</div>` : ''}
          <div class="quick-links">
            <a href="${esc(mapsHref)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">Abrir en Google Maps</a>
          </div>
        </div>
      </div>

      ${order.notas_cocina ? `
        <div class="kitchen-note-callout">
          <strong>Notas para Cocina</strong>
          ${esc(order.notas_cocina)}
        </div>
      ` : ''}

      <!-- Desglose de Productos -->
      <div class="card">
        <div class="card-header">
          <h3>Detalle del Pedido</h3>
          <span class="text-muted">${order.items.reduce((a, i) => a + i.cantidad, 0)} artículos</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Cant.</th>
                <th>Producto</th>
                <th class="num">Precio Unit.</th>
                <th class="num">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${order.items.map((it) => `
                <tr>
                  <td class="fw-700 tabular">${it.cantidad}×</td>
                  <td>${esc(it.nombre)}</td>
                  <td class="num">${money(it.precio_unitario)}</td>
                  <td class="num fw-600">${money(it.subtotal_linea)}</td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot>
              <tr>
                <td colspan="3" class="num text-secondary">Subtotal comida</td>
                <td class="num fw-600">${money(order.subtotal)}</td>
              </tr>
              <tr>
                <td colspan="3" class="num text-secondary">Envío (${esc(order.cliente.nombre_zona)})</td>
                <td class="num fw-600">${money(order.costo_envio)}</td>
              </tr>
              <tr>
                <td colspan="3" class="num fw-700" style="font-size:15px;">TOTAL</td>
                <td class="num fw-700" style="font-size:16px;">${money(order.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <!-- Pago y Cambio -->
      <div class="info-box">
        <h4>Información de Pago y Cambio</h4>
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;">
          <div>Método: <strong>${esc(order.pago?.metodo_pago || 'EFECTIVO')}</strong></div>
          <div>Estado: <strong>${esc(order.pago?.estado_pago || 'PENDIENTE')}</strong></div>
          <div class="tabular">Monto recibido: <strong>${money(order.pago?.monto_recibido || 0)}</strong></div>
          <div class="tabular">Cambio a llevar: <strong class="text-success">${money(order.pago?.cambio || 0)}</strong></div>
        </div>
      </div>

      <!-- Repartidor Asignado o Panel Asignar Repartidor -->
      ${order.repartidor ? `
        <div class="info-box" style="background:var(--metro-teal-soft);border-color:#aed6d3;border-left:4px solid var(--metro-teal);">
          <h4>Repartidor Asignado</h4>
          <div class="fw-700">${esc(order.repartidor.nombre)}</div>
          <div class="text-secondary mt-1">${esc(order.repartidor.vehiculo || 'Sin vehículo registrado')} · Tel: ${esc(order.repartidor.telefono)}</div>
        </div>
      ` : ''}

      ${order.estado === 'LISTO' && canManage ? `
        <div class="driver-assign-panel">
          <h4>Asignar Repartidor Disponible</h4>
          ${availableDrivers.length === 0 ? `
            <div class="text-secondary">No hay repartidores disponibles en este momento. Activa uno en la sección Repartidores.</div>
          ` : `
            <div class="driver-chips">
              ${availableDrivers.map((d) => `
                <button type="button" class="driver-chip-btn" data-assign-driver="${d.id_repartidor}">
                  <div>
                    <div class="fw-700">${esc(d.nombre)}</div>
                    <div class="text-muted" style="font-size:11.5px;">${esc(d.vehiculo || d.telefono)}</div>
                  </div>
                  <span class="badge badge-available">Asignar</span>
                </button>
              `).join('')}
            </div>
          `}
        </div>
      ` : ''}

      <!-- Acciones de Transición de Estado -->
      <div class="action-bar">
        ${order.estado === 'PENDIENTE' ? `
          <button type="button" class="btn btn-primary btn-lg" data-next-state="EN_PREPARACION">Iniciar Preparación</button>
        ` : ''}
        ${order.estado === 'EN_PREPARACION' ? `
          <button type="button" class="btn btn-purple btn-lg" data-next-state="LISTO">Marcar Listo para Envío</button>
        ` : ''}
        ${order.estado === 'EN_CAMINO' && canManage ? `
          <button type="button" class="btn btn-success btn-lg" id="btn-confirm-delivery">Confirmar Entrega y Pago</button>
        ` : ''}
        ${['PENDIENTE', 'EN_PREPARACION'].includes(order.estado) && canManage ? `
          <button type="button" class="btn btn-danger-outline" id="btn-cancel-order" style="margin-left:auto;">Cancelar Pedido</button>
        ` : ''}
        ${['ENTREGADO', 'CANCELADO'].includes(order.estado) ? `
          <span class="text-muted">Este pedido está en estado final (${esc(statusLabel(order.estado))}) y se conserva como registro histórico.</span>
        ` : ''}
      </div>
    </div>
  `;
}

function bindDrawerEvents(container, order, refreshApp) {
  const copyBtn = container.querySelector('#btn-copy-ticket');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(buildWhatsAppTicket(order));
        showToast('Ticket copiado al portapapeles.', 'success');
      } catch {
        showToast('No se pudo copiar automáticamente.', 'error');
      }
    });
  }

  const printReceiptBtn = container.querySelector('#btn-print-receipt');
  if (printReceiptBtn) {
    printReceiptBtn.addEventListener('click', () => openPrintPreviewModal(order, 'cliente'));
  }

  const printKitchenBtn = container.querySelector('#btn-print-kitchen');
  if (printKitchenBtn) {
    printKitchenBtn.addEventListener('click', () => openPrintPreviewModal(order, 'cocina'));
  }

  container.querySelectorAll('[data-next-state]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = btn.dataset.nextState;
      btn.disabled = true;
      try {
        await api.changeOrderStatus(order.id_pedido, target);
        showToast(`Pedido #${order.id_pedido} actualizado a ${statusLabel(target)}.`, 'success');
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
      }
    });
  });

  container.querySelectorAll('[data-assign-driver]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const driverId = Number(btn.dataset.assignDriver);
      btn.disabled = true;
      try {
        await api.assignDriver(order.id_pedido, driverId, true);
        showToast(`Repartidor asignado. Pedido #${order.id_pedido} EN CAMINO.`, 'success');
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
      }
    });
  });

  const deliverBtn = container.querySelector('#btn-confirm-delivery');
  if (deliverBtn) {
    deliverBtn.addEventListener('click', () => {
      openDeliveryConfirmModal(order, refreshApp);
    });
  }

  const cancelBtn = container.querySelector('#btn-cancel-order');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', async () => {
      if (!window.confirm(`¿Seguro que deseas cancelar el pedido #${order.id_pedido}? Quedará guardado en el historial.`)) {
        return;
      }
      cancelBtn.disabled = true;
      try {
        await api.changeOrderStatus(order.id_pedido, 'CANCELADO');
        showToast(`Pedido #${order.id_pedido} cancelado.`, 'info');
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
        cancelBtn.disabled = false;
      }
    });
  }
}
