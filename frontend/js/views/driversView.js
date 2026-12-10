import { api } from '../api.js';
import {
  esc,
  money,
  statusLabel,
  paymentStatusBadge,
  todayISO,
  googleMapsLink,
  whatsAppLink,
  showToast,
  openModal,
} from '../utils.js';
import { openDeliveryConfirmModal } from './dispatchView.js';
import { downloadCsv, openPrintPreviewModal } from '../printExport.js';

let selectedDriverFilter = '';

export async function renderDriversView(container, refreshApp) {
  const [drivers, activeDeliveries] = await Promise.all([
    api.listDrivers(false),
    api.listOrders({ vista: 'entregas', id_repartidor: selectedDriverFilter || undefined }),
  ]);

  const availableDrivers = drivers.filter((d) => d.disponible);

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h2>Repartidores y Entregas Activas</h2>
        <p>Controla disponibilidad de repartidores, revisa efectivo/cambio a llevar y confirma entregas.</p>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <button type="button" id="btn-export-deliveries" class="btn btn-ghost">Exportar Entregas CSV</button>
        <button type="button" id="btn-new-driver" class="btn btn-primary">Nuevo Repartidor</button>
      </div>
    </div>

    <!-- Tarjetas de Repartidores -->
    <div class="drivers-grid">
      ${drivers.map((d) => `
        <div class="driver-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div>
              <div class="fw-700" style="font-size:15px;">${esc(d.nombre)}</div>
              <div class="text-muted" style="font-size:12px;">${esc(d.vehiculo || 'Sin vehículo')}</div>
            </div>
            <span class="badge ${d.disponible ? 'badge-available' : 'badge-busy'}">
              ${d.disponible ? 'Disponible' : 'Ocupado / Inactivo'}
            </span>
          </div>
          <div class="text-secondary" style="font-size:12.5px;">
            Tel: ${esc(d.telefono)} · En ruta: <strong>${d.entregas_activas}</strong> · Hoy: <strong>${d.entregados_hoy}</strong>
          </div>
          <div style="display:flex;gap:6px;margin-top:4px;">
            <button type="button" class="btn btn-ghost btn-sm" data-toggle-driver="${d.id_repartidor}" data-next-disp="${d.disponible ? '0' : '1'}">
              ${d.disponible ? 'Marcar Ocupado' : 'Marcar Disponible'}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" data-edit-driver="${d.id_repartidor}">Editar</button>
          </div>
        </div>
      `).join('')}
    </div>

    <!-- Filtro y Lista de Entregas Activas -->
    <div class="card">
      <div class="card-header">
        <h3>Entregas en Curso y Listas para Salida (${activeDeliveries.length})</h3>
        <div style="display:flex;align-items:center;gap:8px;">
          <label for="filter-driver-select" style="margin:0;white-space:nowrap;">Filtrar repartidor:</label>
          <select id="filter-driver-select" style="width:auto;min-width:190px;">
            <option value="">Todos los pedidos activos</option>
            ${drivers.map((d) => `<option value="${d.id_repartidor}" ${String(selectedDriverFilter) === String(d.id_repartidor) ? 'selected' : ''}>${esc(d.nombre)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="card-body">
        ${activeDeliveries.length === 0 ? `
          <div class="empty-state">
            <div>No hay entregas listas o en camino con el filtro actual.</div>
          </div>
        ` : `
          <div class="delivery-cards-grid">
            ${activeDeliveries.map((o) => {
              const cashToCollect = o.pago && o.pago.estado_pago === 'PAGADO' ? 0 : Number(o.total);
              const changeToCarry = o.pago && o.pago.metodo_pago === 'EFECTIVO' ? Number(o.pago.cambio || 0) : 0;
              return `
                <article class="card" style="border-top:4px solid ${o.estado === 'EN_CAMINO' ? 'var(--metro-teal)' : 'var(--metro-purple)'};">
                  <div class="card-body" style="display:flex;flex-direction:column;gap:10px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <span class="fw-700 tabular" style="font-size:16px;">Pedido #${o.id_pedido}</span>
                      <span class="badge badge-${esc(o.estado)}">${esc(statusLabel(o.estado))}</span>
                    </div>

                    <div>
                      <div class="fw-700">${esc(o.cliente.nombre)}</div>
                      <div class="text-secondary mt-1">${esc(o.cliente.direccion)}</div>
                      <div class="text-muted" style="font-size:12px;">Zona: ${esc(o.cliente.nombre_zona)} ${o.cliente.referencias ? `· Ref: ${esc(o.cliente.referencias)}` : ''}</div>
                    </div>

                    <div class="cash-highlight">
                      <div>
                        <div class="text-muted" style="font-size:11px;font-weight:700;text-transform:uppercase;">Cobrar al entregar</div>
                        <div class="fw-700 tabular" style="font-size:17px;color:${cashToCollect > 0 ? '#065f46' : '#475569'};">
                          ${cashToCollect > 0 ? money(cashToCollect) : 'Ya Pagado ($0.00)'}
                        </div>
                      </div>
                      <div>
                        <div class="text-muted" style="font-size:11px;font-weight:700;text-transform:uppercase;">Cambio a llevar</div>
                        <div class="fw-700 tabular" style="font-size:17px;">${money(changeToCarry)}</div>
                      </div>
                    </div>

                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                      ${paymentStatusBadge(o.pago)}
                      <div style="display:flex;gap:6px;">
                        <button type="button" class="btn btn-ghost btn-sm" data-print-delivery="${o.id_pedido}">Ticket</button>
                        <a href="${esc(googleMapsLink(o.cliente.direccion, o.cliente.nombre_zona))}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">Maps</a>
                        <a href="${esc(whatsAppLink(o.cliente.telefono))}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">WhatsApp</a>
                      </div>
                    </div>

                    ${o.estado === 'EN_CAMINO' ? `
                      <div class="text-secondary" style="font-size:12.5px;">Repartidor: <strong>${esc(o.repartidor?.nombre || '—')}</strong></div>
                      <button type="button" class="btn btn-success btn-block" data-deliver-order="${o.id_pedido}">
                        Confirmar Entrega y Pago
                      </button>
                    ` : `
                      <div style="display:flex;gap:6px;align-items:center;">
                        <select class="assign-select" data-order-select="${o.id_pedido}">
                          <option value="">Asignar repartidor disponible...</option>
                          ${availableDrivers.map((d) => `<option value="${d.id_repartidor}">${esc(d.nombre)}</option>`).join('')}
                        </select>
                        <button type="button" class="btn btn-purple btn-sm" data-assign-btn="${o.id_pedido}">Enviar</button>
                      </div>
                    `}
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        `}
      </div>
    </div>
  `;

  container.querySelector('#filter-driver-select').addEventListener('change', (e) => {
    selectedDriverFilter = e.target.value;
    renderDriversView(container, refreshApp);
  });

  container.querySelector('#btn-export-deliveries').addEventListener('click', () => {
    if (activeDeliveries.length === 0) {
      showToast('No hay entregas activas para exportar.', 'info');
      return;
    }
    downloadCsv(
      `hoja_entregas_${todayISO()}.csv`,
      ['ID Pedido', 'Estado', 'Repartidor', 'Cliente', 'Teléfono', 'Dirección', 'Referencias', 'Zona', 'Método Pago', 'Estado Pago', 'Total', 'Cobrar al Entregar', 'Cambio a Llevar'],
      activeDeliveries.map((o) => {
        const cobrar = o.pago && o.pago.estado_pago === 'PAGADO' ? '0.00' : o.total;
        const cambio = o.pago && o.pago.metodo_pago === 'EFECTIVO' ? (o.pago.cambio || '0.00') : '0.00';
        return [
          o.id_pedido,
          o.estado,
          o.repartidor?.nombre || 'Sin asignar',
          o.cliente.nombre,
          o.cliente.telefono,
          o.cliente.direccion,
          o.cliente.referencias || '',
          o.cliente.nombre_zona,
          o.pago?.metodo_pago || '',
          o.pago?.estado_pago || '',
          o.total,
          cobrar,
          cambio,
        ];
      })
    );
  });

  container.querySelectorAll('[data-print-delivery]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const order = activeDeliveries.find((o) => o.id_pedido === Number(btn.dataset.printDelivery));
      if (order) openPrintPreviewModal(order, 'cliente');
    });
  });

  container.querySelector('#btn-new-driver').addEventListener('click', () => {
    openDriverModal(null, refreshApp);
  });

  container.querySelectorAll('[data-edit-driver]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const drv = drivers.find((d) => d.id_repartidor === Number(btn.dataset.editDriver));
      if (drv) openDriverModal(drv, refreshApp);
    });
  });

  container.querySelectorAll('[data-toggle-driver]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.toggleDriver);
      const next = btn.dataset.nextDisp === '1';
      try {
        await api.toggleDriver(id, next);
        showToast('Disponibilidad actualizada.', 'success');
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  container.querySelectorAll('[data-deliver-order]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const order = activeDeliveries.find((o) => o.id_pedido === Number(btn.dataset.deliverOrder));
      if (order) openDeliveryConfirmModal(order, refreshApp);
    });
  });

  container.querySelectorAll('[data-assign-btn]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const orderId = Number(btn.dataset.assignBtn);
      const sel = container.querySelector(`[data-order-select="${orderId}"]`);
      const driverId = Number(sel?.value || 0);
      if (!driverId) {
        showToast('Selecciona un repartidor disponible.', 'error');
        return;
      }
      try {
        await api.assignDriver(orderId, driverId, true);
        showToast(`Pedido #${orderId} asignado y EN CAMINO.`, 'success');
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function openDriverModal(driver, refreshApp) {
  const isEdit = Boolean(driver);
  openModal(isEdit ? 'Editar Repartidor' : 'Nuevo Repartidor', `
    <form id="driver-form">
      <div class="form-group">
        <label for="drv-nombre">Nombre *</label>
        <input id="drv-nombre" required value="${esc(driver?.nombre || '')}" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="drv-tel">Teléfono *</label>
          <input id="drv-tel" required value="${esc(driver?.telefono || '')}" />
        </div>
        <div class="form-group">
          <label for="drv-veh">Vehículo</label>
          <input id="drv-veh" value="${esc(driver?.vehiculo || '')}" placeholder="Ej. Moto Honda 150" />
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block mt-2">${isEdit ? 'Guardar Cambios' : 'Registrar Repartidor'}</button>
    </form>
  `, (bodyEl, close) => {
    bodyEl.querySelector('#driver-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const payload = {
        nombre: bodyEl.querySelector('#drv-nombre').value.trim(),
        telefono: bodyEl.querySelector('#drv-tel').value.trim(),
        vehiculo: bodyEl.querySelector('#drv-veh').value.trim(),
        disponible: driver ? driver.disponible : true,
      };
      try {
        if (isEdit) await api.updateDriver(driver.id_repartidor, payload);
        else await api.createDriver(payload);
        showToast(isEdit ? 'Repartidor actualizado.' : 'Repartidor creado.', 'success');
        close();
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
