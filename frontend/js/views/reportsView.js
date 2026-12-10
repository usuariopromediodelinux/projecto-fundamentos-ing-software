import { api } from '../api.js';
import {
  esc,
  money,
  statusLabel,
  formatDateTime,
  todayISO,
  daysAgoISO,
  showToast,
} from '../utils.js';
import { printCurrentReportView } from '../printExport.js';

let reportDesde = daysAgoISO(7);
let reportHasta = todayISO();

export async function renderReportsView(container) {
  let data;
  try {
    data = await api.getReportSummary(reportDesde, reportHasta);
  } catch (err) {
    showToast(err.message, 'error');
    return;
  }

  const r = data.resumen;
  const maxUnits = Math.max(1, ...data.top_productos.map((p) => p.unidades_vendidas));

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h2>Reportes de Ventas e Historial</h2>
        <p>Periodo: <strong>${esc(data.rango.desde)}</strong> a <strong>${esc(data.rango.hasta)}</strong> · Ventas cerradas (ENTREGADO), estados y productos más vendidos.</p>
      </div>
      <div class="no-print" style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;">
        <div>
          <label for="rep-desde">Desde</label>
          <input id="rep-desde" type="date" value="${esc(reportDesde)}" style="width:140px;" />
        </div>
        <div>
          <label for="rep-hasta">Hasta</label>
          <input id="rep-hasta" type="date" value="${esc(reportHasta)}" style="width:140px;" />
        </div>
        <button type="button" id="rep-apply" class="btn btn-primary">Consultar</button>
        <button type="button" id="rep-today" class="btn btn-ghost btn-sm">Hoy</button>
        <button type="button" id="rep-7d" class="btn btn-ghost btn-sm">7 días</button>
        <button type="button" id="rep-csv-sales" class="btn btn-ghost btn-sm">Exportar Ventas CSV</button>
        <button type="button" id="rep-csv-products" class="btn btn-ghost btn-sm">Top Productos CSV</button>
        <button type="button" id="rep-print" class="btn btn-ghost btn-sm">Imprimir Reporte</button>
      </div>
    </div>

    <!-- Tarjetas Resumen -->
    <div class="stats-grid">
      <div class="stat-card" style="border-top:3px solid var(--metro-green);">
        <div class="stat-label">Ventas Totales (Entregados)</div>
        <div class="stat-value text-success">${money(r.ventas_totales)}</div>
        <div class="text-muted mt-1" style="font-size:12px;">Comida ${money(r.ventas_comida)} + Envíos ${money(r.total_envios)}</div>
      </div>
      <div class="stat-card" style="border-top:3px solid var(--metro-blue);">
        <div class="stat-label">Pedidos Entregados</div>
        <div class="stat-value">${r.pedidos_entregados} <span class="text-muted" style="font-size:14px;">/ ${r.total_pedidos}</span></div>
        <div class="text-muted mt-1" style="font-size:12px;">Cancelados: ${r.pedidos_cancelados}</div>
      </div>
      <div class="stat-card" style="border-top:3px solid var(--metro-purple);">
        <div class="stat-label">Ticket Promedio</div>
        <div class="stat-value">${money(r.ticket_promedio)}</div>
        <div class="text-muted mt-1" style="font-size:12px;">Por venta completada</div>
      </div>
      <div class="stat-card" style="border-top:3px solid var(--metro-teal);">
        <div class="stat-label">Total Envíos Cobrados</div>
        <div class="stat-value">${money(r.total_envios)}</div>
        <div class="text-muted mt-1" style="font-size:12px;">Tarifas congeladas históricas</div>
      </div>
    </div>

    <!-- Desgloses -->
    <div class="info-grid mb-2">
      <section class="card">
        <div class="card-header">
          <h3>Productos Más Vendidos</h3>
          <span class="text-muted">Solo pedidos entregados</span>
        </div>
        <div class="card-body">
          ${data.top_productos.length === 0 ? '<div class="text-muted">Sin ventas completadas en este periodo.</div>' : data.top_productos.map((p) => {
            const pct = Math.round((p.unidades_vendidas / maxUnits) * 100);
            return `
              <div class="bar-row">
                <div class="bar-row-top">
                  <span><strong>${esc(p.nombre)}</strong> <span class="text-muted">(${esc(p.categoria)})</span></span>
                  <span class="tabular fw-700">${p.unidades_vendidas} u. · ${money(p.ingresos)}</span>
                </div>
                <div class="bar-track"><div class="bar-fill" style="width:${pct}%;"></div></div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <div style="display:flex;flex-direction:column;gap:12px;">
        <section class="card">
          <div class="card-header"><h3>Pedidos por Estado</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Estado</th><th class="num">Pedidos</th><th class="num">Monto</th></tr></thead>
              <tbody>
                ${data.por_estado.length === 0 ? '<tr><td colspan="3" class="text-muted">Sin registros.</td></tr>' : data.por_estado.map((e) => `
                  <tr>
                    <td><span class="badge badge-${esc(e.estado)}">${esc(statusLabel(e.estado))}</span></td>
                    <td class="num fw-700">${e.cantidad}</td>
                    <td class="num">${money(e.monto)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </section>

        <section class="card">
          <div class="card-header"><h3>Ingresos por Método de Pago</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Método</th><th class="num">Pedidos</th><th class="num">Total Cobrado</th></tr></thead>
              <tbody>
                ${data.por_metodo_pago.length === 0 ? '<tr><td colspan="3" class="text-muted">Sin ventas entregadas.</td></tr>' : data.por_metodo_pago.map((m) => `
                  <tr>
                    <td class="fw-600">${esc(m.metodo_pago)}</td>
                    <td class="num">${m.pedidos}</td>
                    <td class="num fw-700 text-success">${money(m.monto)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>

    <!-- Historial Archivado de Ventas -->
    <section class="card mt-2">
      <div class="card-header">
        <h3>Historial de Pedidos del Periodo (${data.historial.length})</h3>
        <span class="text-muted">Registro permanente auditable</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Fecha y Hora</th>
              <th>Cliente</th>
              <th>Zona</th>
              <th>Repartidor</th>
              <th>Pago</th>
              <th>Estado</th>
              <th class="num">Total</th>
            </tr>
          </thead>
          <tbody>
            ${data.historial.length === 0 ? '<tr><td colspan="8" class="empty-state">No hay pedidos en este rango de fechas.</td></tr>' : data.historial.map((h) => `
              <tr>
                <td class="fw-700 tabular">#${h.id_pedido}</td>
                <td class="tabular">${formatDateTime(h.fecha_hora)}</td>
                <td>${esc(h.cliente_nombre)} <span class="text-muted">(${esc(h.cliente_telefono)})</span></td>
                <td>${esc(h.nombre_zona)}</td>
                <td>${esc(h.repartidor_nombre || '—')}</td>
                <td>${esc(h.metodo_pago || '—')} <span class="text-muted">(${esc(h.estado_pago || '—')})</span></td>
                <td><span class="badge badge-${esc(h.estado)}">${esc(statusLabel(h.estado))}</span></td>
                <td class="num fw-700">${money(h.total)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  container.querySelector('#rep-apply').addEventListener('click', () => {
    reportDesde = container.querySelector('#rep-desde').value;
    reportHasta = container.querySelector('#rep-hasta').value;
    renderReportsView(container);
  });
  container.querySelector('#rep-today').addEventListener('click', () => {
    reportDesde = todayISO();
    reportHasta = todayISO();
    renderReportsView(container);
  });
  container.querySelector('#rep-7d').addEventListener('click', () => {
    reportDesde = daysAgoISO(7);
    reportHasta = todayISO();
    renderReportsView(container);
  });

  container.querySelector('#rep-csv-sales').addEventListener('click', async () => {
    try {
      const name = await api.downloadReportCsv(reportDesde, reportHasta, 'historial');
      showToast(`Descargado: ${name}`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#rep-csv-products').addEventListener('click', async () => {
    try {
      const name = await api.downloadReportCsv(reportDesde, reportHasta, 'productos');
      showToast(`Descargado: ${name}`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#rep-print').addEventListener('click', () => {
    printCurrentReportView();
  });
}
