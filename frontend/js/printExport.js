/**
 * Herramientas de impresión (Ticket Cliente 80mm, Comanda Cocina, Reportes)
 * y exportación CSV compatible con Excel (UTF-8 BOM, RFC-4180).
 */

import { esc, money, statusLabel, formatDateTime, showToast, openModal } from './utils.js';

/**
 * Escapa una celda según RFC-4180 y protege contra inyección de fórmulas en Excel.
 */
function csvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Genera y descarga un archivo .csv en UTF-8 con BOM (acentos correctos en Excel).
 */
export function downloadCsv(filename, headers, rows) {
  const lines = [
    headers.map(csvCell).join(','),
    ...rows.map((row) => row.map(csvCell).join(',')),
  ];
  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  showToast(`Archivo ${a.download} descargado (${rows.length} registros).`, 'success');
}

/**
 * Construye el HTML de un ticket térmico 80mm para cliente.
 */
export function buildCustomerReceiptHtml(order) {
  const pago = order.pago;
  return `
    <div class="thermal-ticket">
      <div class="ticket-center ticket-title">PEDIDOS COMIDA</div>
      <div class="ticket-center ticket-sub">COMPROBANTE DE PEDIDO</div>
      <div class="ticket-divider"></div>

      <div class="ticket-kv"><span>Pedido:</span><strong>#${order.id_pedido}</strong></div>
      <div class="ticket-kv"><span>Fecha:</span><span>${esc(formatDateTime(order.fecha_hora))}</span></div>
      <div class="ticket-kv"><span>Estado:</span><span>${esc(statusLabel(order.estado))}</span></div>
      <div class="ticket-kv"><span>Atendió:</span><span>${esc(order.usuario?.nombre || '—')}</span></div>
      <div class="ticket-divider"></div>

      <div class="ticket-section-label">CLIENTE Y ENTREGA</div>
      <div class="ticket-bold">${esc(order.cliente.nombre)}</div>
      <div>Tel: ${esc(order.cliente.telefono)}</div>
      <div>${esc(order.cliente.direccion)}</div>
      <div>Zona: ${esc(order.cliente.nombre_zona)}</div>
      ${order.cliente.referencias ? `<div>Ref: ${esc(order.cliente.referencias)}</div>` : ''}
      ${order.repartidor ? `<div>Repartidor: ${esc(order.repartidor.nombre)}</div>` : ''}
      <div class="ticket-divider"></div>

      <div class="ticket-section-label">DETALLE DE CONSUMO</div>
      <table class="ticket-table">
        <thead>
          <tr>
            <th>Cant</th>
            <th>Producto</th>
            <th class="num">Importe</th>
          </tr>
        </thead>
        <tbody>
          ${order.items.map((it) => `
            <tr>
              <td class="tabular">${it.cantidad}x</td>
              <td>
                ${esc(it.nombre)}
                <div class="ticket-unit-price">@ ${money(it.precio_unitario)}</div>
              </td>
              <td class="num tabular">${money(it.subtotal_linea)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="ticket-divider"></div>

      <div class="ticket-kv"><span>Subtotal:</span><span class="tabular">${money(order.subtotal)}</span></div>
      <div class="ticket-kv"><span>Envío (${esc(order.cliente.nombre_zona)}):</span><span class="tabular">${money(order.costo_envio)}</span></div>
      <div class="ticket-kv ticket-grand"><span>TOTAL:</span><span class="tabular">${money(order.total)}</span></div>

      ${pago ? `
        <div class="ticket-divider"></div>
        <div class="ticket-kv"><span>Pago:</span><span>${esc(pago.metodo_pago)} (${esc(pago.estado_pago)})</span></div>
        ${Number(pago.monto_recibido) > 0 ? `<div class="ticket-kv"><span>Recibido:</span><span class="tabular">${money(pago.monto_recibido)}</span></div>` : ''}
        ${pago.metodo_pago === 'EFECTIVO' ? `<div class="ticket-kv"><span>Cambio:</span><strong class="tabular">${money(pago.cambio)}</strong></div>` : ''}
      ` : ''}

      ${order.notas_cocina ? `
        <div class="ticket-divider"></div>
        <div class="ticket-section-label">NOTAS</div>
        <div>${esc(order.notas_cocina)}</div>
      ` : ''}

      <div class="ticket-divider"></div>
      <div class="ticket-center ticket-sub">Gracias por su preferencia</div>
    </div>
  `;
}

/**
 * Construye el HTML de una comanda de cocina (80mm, sin precios, cantidades grandes).
 */
export function buildKitchenTicketHtml(order) {
  return `
    <div class="thermal-ticket thermal-kitchen">
      <div class="ticket-center ticket-title">COMANDA DE COCINA</div>
      <div class="ticket-center ticket-order-big">PEDIDO #${order.id_pedido}</div>
      <div class="ticket-center ticket-sub">${esc(formatDateTime(order.fecha_hora))}</div>
      <div class="ticket-divider"></div>

      <div class="ticket-kv"><span>Cliente:</span><strong>${esc(order.cliente.nombre)}</strong></div>
      <div class="ticket-kv"><span>Zona:</span><span>${esc(order.cliente.nombre_zona)}</span></div>
      <div class="ticket-divider"></div>

      <div class="ticket-section-label">PLATILLOS A PREPARAR</div>
      <div class="ticket-kitchen-items">
        ${order.items.map((it) => `
          <div class="ticket-kitchen-row">
            <span class="ticket-kitchen-qty">${it.cantidad}x</span>
            <span class="ticket-kitchen-name">${esc(it.nombre)}</span>
          </div>
        `).join('')}
      </div>

      ${order.notas_cocina ? `
        <div class="ticket-divider"></div>
        <div class="ticket-kitchen-note">
          <div class="ticket-section-label">NOTAS IMPORTANTES</div>
          <div>${esc(order.notas_cocina)}</div>
        </div>
      ` : ''}

      <div class="ticket-divider"></div>
      <div class="ticket-center ticket-sub">Total artículos: ${order.items.reduce((a, i) => a + i.cantidad, 0)}</div>
    </div>
  `;
}

/**
 * Envía HTML arbitrario al contenedor dedicado #print-root e invoca window.print().
 */
export function printHtmlDocument(html, modeClass = 'print-mode-ticket') {
  const printRoot = document.getElementById('print-root');
  if (!printRoot) {
    window.print();
    return;
  }

  printRoot.innerHTML = html;
  document.body.classList.add('is-printing-custom', modeClass);

  const cleanup = () => {
    document.body.classList.remove('is-printing-custom', modeClass);
    printRoot.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  setTimeout(() => {
    window.print();
    // Respaldo por si el navegador no dispara afterprint
    setTimeout(cleanup, 1500);
  }, 50);
}

/**
 * Abre un modal con vista previa fiel del Ticket Cliente / Comanda Cocina y botón de impresión.
 */
export function openPrintPreviewModal(order, initialType = 'cliente') {
  let currentType = initialType;

  const html = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap;">
      <div class="filter-pills">
        <button type="button" class="pill-btn ${currentType === 'cliente' ? 'active' : ''}" data-preview-type="cliente">Ticket Cliente (80mm)</button>
        <button type="button" class="pill-btn ${currentType === 'cocina' ? 'active' : ''}" data-preview-type="cocina">Comanda Cocina</button>
      </div>
      <button type="button" id="btn-do-print" class="btn btn-primary btn-sm">Imprimir ahora</button>
    </div>
    <div id="ticket-preview-stage" class="ticket-preview-stage"></div>
  `;

  openModal(`Impresión — Pedido #${order.id_pedido}`, html, (bodyEl) => {
    const stage = bodyEl.querySelector('#ticket-preview-stage');
    const renderStage = () => {
      stage.innerHTML = currentType === 'cocina'
        ? buildKitchenTicketHtml(order)
        : buildCustomerReceiptHtml(order);
    };

    bodyEl.querySelectorAll('[data-preview-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentType = btn.dataset.previewType;
        bodyEl.querySelectorAll('[data-preview-type]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderStage();
      });
    });

    bodyEl.querySelector('#btn-do-print').addEventListener('click', () => {
      const docHtml = currentType === 'cocina'
        ? buildKitchenTicketHtml(order)
        : buildCustomerReceiptHtml(order);
      printHtmlDocument(docHtml, 'print-mode-ticket');
    });

    renderStage();
  });
}

/**
 * Imprime la vista actual de reportes (usa reglas @media print para ocultar navegación).
 */
export function printCurrentReportView() {
  window.print();
}
