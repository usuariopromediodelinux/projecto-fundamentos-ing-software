import { api } from '../api.js';
import {
  esc,
  statusLabel,
  formatTime,
  elapsedMinutes,
  showToast,
} from '../utils.js';
import { openPrintPreviewModal } from '../printExport.js';

export async function renderKdsView(container, refreshApp) {
  const orders = await api.listOrders({ vista: 'cocina' });

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h2>Pantalla de Cocina (KDS)</h2>
        <p>Órdenes activas ordenadas cronológicamente (más antiguas primero). Un clic para avanzar.</p>
      </div>
      <div class="badge badge-EN_PREPARACION" style="font-size:12px;padding:6px 12px;">
        ${orders.length} orden(es) en cola
      </div>
    </div>

    ${orders.length === 0 ? `
      <div class="card">
        <div class="empty-state">
          <h3>Cocina al día</h3>
          <p>No hay pedidos pendientes ni en preparación en este momento.</p>
        </div>
      </div>
    ` : `
      <div class="kds-grid">
        ${orders.map((o) => `
          <article class="kds-card kds-${esc(o.estado)}">
            <div class="kds-card-head">
              <div>
                <div class="kds-order-num tabular">#${o.id_pedido}</div>
                <div style="font-size:12px;opacity:0.9;">${esc(statusLabel(o.estado))} · ${formatTime(o.fecha_hora)}</div>
              </div>
              <span class="kds-timer">${elapsedMinutes(o.fecha_hora)}</span>
            </div>

            <div class="kds-card-body">
              <div style="font-size:13px;color:var(--text-secondary);">
                Cliente: <strong>${esc(o.cliente.nombre)}</strong> · Zona ${esc(o.cliente.nombre_zona)}
              </div>

              ${o.notas_cocina ? `
                <div class="kitchen-note-callout">
                  <strong>Nota de Cocina</strong>
                  ${esc(o.notas_cocina)}
                </div>
              ` : ''}

              <ul class="kds-item-list">
                ${o.items.map((it) => `
                  <li>
                    <span class="kds-qty">${it.cantidad}×</span>
                    <span>${esc(it.nombre)}</span>
                  </li>
                `).join('')}
              </ul>
            </div>

            <div class="kds-card-foot" style="display:flex;gap:8px;">
              ${o.estado === 'PENDIENTE' ? `
                <button type="button" class="btn btn-primary btn-lg" style="flex:1;" data-kds-id="${o.id_pedido}" data-kds-next="EN_PREPARACION">
                  Iniciar Preparación
                </button>
              ` : `
                <button type="button" class="btn btn-success btn-lg" style="flex:1;" data-kds-id="${o.id_pedido}" data-kds-next="LISTO">
                  Marcar Listo para Entrega
                </button>
              `}
              <button type="button" class="btn btn-ghost btn-sm" data-kds-print="${o.id_pedido}" title="Imprimir comanda de cocina">
                Imprimir
              </button>
            </div>
          </article>
        `).join('')}
      </div>
    `}
  `;

  container.querySelectorAll('[data-kds-print]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const order = orders.find((o) => o.id_pedido === Number(btn.dataset.kdsPrint));
      if (order) openPrintPreviewModal(order, 'cocina');
    });
  });

  container.querySelectorAll('[data-kds-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.kdsId);
      const next = btn.dataset.kdsNext;
      btn.disabled = true;
      try {
        await api.changeOrderStatus(id, next);
        showToast(`Pedido #${id} actualizado a ${statusLabel(next)}.`, 'success');
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
      }
    });
  });
}
