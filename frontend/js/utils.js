/**
 * Utilidades de formato, escape seguro contra XSS, enlaces WhatsApp/Maps y toasts.
 */

export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function money(value) {
  const num = Number(value || 0);
  return `$${num.toFixed(2)}`;
}

export function statusLabel(estado) {
  const map = {
    PENDIENTE: 'Pendiente',
    EN_PREPARACION: 'En Preparación',
    LISTO: 'Listo',
    EN_CAMINO: 'En Camino',
    ENTREGADO: 'Entregado',
    CANCELADO: 'Cancelado',
  };
  return map[estado] || estado;
}

export function paymentStatusBadge(pago) {
  if (!pago) return '<span class="badge badge-PAGO_PENDIENTE">Sin pago</span>';
  const cls = pago.estado_pago === 'PAGADO'
    ? 'badge-PAGADO'
    : pago.estado_pago === 'REEMBOLSADO'
      ? 'badge-REEMBOLSADO'
      : 'badge-PAGO_PENDIENTE';
  return `<span class="badge ${cls}">${esc(pago.metodo_pago)} / ${esc(pago.estado_pago)}</span>`;
}

export function formatTime(dateTimeStr) {
  if (!dateTimeStr) return '—';
  const safe = dateTimeStr.replace(' ', 'T');
  const d = new Date(safe);
  if (Number.isNaN(d.getTime())) return dateTimeStr;
  return d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(dateTimeStr) {
  if (!dateTimeStr) return '—';
  const safe = dateTimeStr.replace(' ', 'T');
  const d = new Date(safe);
  if (Number.isNaN(d.getTime())) return dateTimeStr;
  return d.toLocaleString('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function elapsedMinutes(dateTimeStr) {
  if (!dateTimeStr) return '—';
  const safe = dateTimeStr.replace(' ', 'T');
  const d = new Date(safe);
  if (Number.isNaN(d.getTime())) return '—';
  const diffMin = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
  if (diffMin < 60) return `hace ${diffMin} min`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return `hace ${h}h ${m}m`;
}

export function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysAgoISO(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function buildWhatsAppTicket(order) {
  const lines = [
    `*Confirmación de Pedido #${order.id_pedido}*`,
    `Cliente: ${order.cliente.nombre}`,
    `Dirección: ${order.cliente.direccion} (${order.cliente.nombre_zona})`,
    '',
    '*Detalle:*',
    ...order.items.map((it) => `- ${it.cantidad}x ${it.nombre}: ${money(it.subtotal_linea)}`),
    '',
    `Subtotal: ${money(order.subtotal)}`,
    `Envío (${order.cliente.nombre_zona}): ${money(order.costo_envio)}`,
    `*TOTAL: ${money(order.total)}*`,
  ];

  if (order.pago) {
    lines.push(`Método de pago: ${order.pago.metodo_pago} (${order.pago.estado_pago})`);
    if (order.pago.metodo_pago === 'EFECTIVO' && Number(order.pago.monto_recibido) > 0) {
      lines.push(`Paga con: ${money(order.pago.monto_recibido)} | Cambio: ${money(order.pago.cambio)}`);
    }
  }
  if (order.notas_cocina) {
    lines.push(`Notas: ${order.notas_cocina}`);
  }
  lines.push('', 'Gracias por tu preferencia.');
  return lines.join('\n');
}

export function whatsAppLink(phone, message = '') {
  const digits = String(phone || '').replace(/\D+/g, '');
  const full = digits.length === 10 ? `52${digits}` : digits;
  const qs = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${full}${qs}`;
}

export function googleMapsLink(address, zone = '') {
  const query = [address, zone].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 3400);
}

export function openModal(title, htmlContent, onMount = null) {
  const backdrop = document.getElementById('modal-backdrop');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  if (!backdrop || !titleEl || !bodyEl) return;

  titleEl.textContent = title;
  bodyEl.innerHTML = htmlContent;
  backdrop.classList.remove('hidden');

  if (typeof onMount === 'function') {
    onMount(bodyEl, closeModal);
  }
}

export function closeModal() {
  const backdrop = document.getElementById('modal-backdrop');
  if (backdrop) backdrop.classList.add('hidden');
}
