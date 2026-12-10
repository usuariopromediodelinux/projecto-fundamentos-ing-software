import { api } from '../api.js';
import { store } from '../state.js';
import {
  esc,
  money,
  statusLabel,
  formatDateTime,
  todayISO,
  whatsAppLink,
  showToast,
  openModal,
} from '../utils.js';
import { downloadCsv } from '../printExport.js';

let searchTerm = '';

export async function renderCustomersView(container, refreshApp, navigateTo) {
  const [clients, zones] = await Promise.all([
    api.listClients(searchTerm),
    api.listZones(),
  ]);

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h2>Directorio de Clientes</h2>
        <p>Consulta direcciones, zonas, historial de compras o inicia un pedido directo.</p>
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <input id="clients-search" type="search" placeholder="Buscar nombre, teléfono o dirección..." value="${esc(searchTerm)}" style="width:250px;" />
        <button type="button" id="btn-export-clients" class="btn btn-ghost">Exportar CSV</button>
        <button type="button" id="btn-new-client" class="btn btn-primary">Nuevo Cliente</button>
      </div>
    </div>

    <div class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Cliente</th>
              <th>WhatsApp</th>
              <th>Dirección y Referencias</th>
              <th>Zona / Envío</th>
              <th class="num">Pedidos</th>
              <th class="num">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${clients.length === 0 ? `
              <tr><td colspan="6" class="empty-state">No se encontraron clientes.</td></tr>
            ` : clients.map((c) => `
              <tr>
                <td class="fw-600">${esc(c.nombre)}</td>
                <td class="tabular">
                  <a href="${esc(whatsAppLink(c.telefono))}" target="_blank" rel="noopener" class="text-success fw-600" style="text-decoration:none;">
                    ${esc(c.telefono)}
                  </a>
                </td>
                <td>
                  <div>${esc(c.direccion)}</div>
                  ${c.referencias ? `<div class="text-muted" style="font-size:12px;">${esc(c.referencias)}</div>` : ''}
                </td>
                <td>
                  <div class="fw-600">${esc(c.nombre_zona)}</div>
                  <div class="text-muted tabular" style="font-size:12px;">${money(c.costo_envio)}</div>
                </td>
                <td class="num fw-700">${c.total_pedidos ?? 0}</td>
                <td class="num" style="white-space:nowrap;">
                  <button type="button" class="btn btn-primary btn-sm" data-order-client="${c.id_cliente}">Pedir</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-hist-client="${c.id_cliente}">Historial</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-edit-client="${c.id_cliente}">Editar</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const searchInp = container.querySelector('#clients-search');
  let timer = null;
  searchInp.addEventListener('input', () => {
    searchTerm = searchInp.value;
    clearTimeout(timer);
    timer = setTimeout(() => renderCustomersView(container, refreshApp, navigateTo), 250);
  });

  container.querySelector('#btn-export-clients').addEventListener('click', () => {
    if (clients.length === 0) {
      showToast('No hay clientes para exportar.', 'info');
      return;
    }
    downloadCsv(
      `clientes_${todayISO()}.csv`,
      ['ID Cliente', 'Nombre', 'Teléfono WhatsApp', 'Dirección', 'Referencias', 'Zona', 'Costo Envío', 'Total Pedidos', 'Registrado En'],
      clients.map((c) => [
        c.id_cliente,
        c.nombre,
        c.telefono,
        c.direccion,
        c.referencias || '',
        c.nombre_zona,
        c.costo_envio,
        c.total_pedidos ?? 0,
        c.creado_en,
      ])
    );
  });

  container.querySelector('#btn-new-client').addEventListener('click', () => {
    openClientModal(null, zones, refreshApp);
  });

  container.querySelectorAll('[data-order-client]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const c = clients.find((x) => x.id_cliente === Number(btn.dataset.orderClient));
      if (c) {
        store.preselectedClient = c;
        navigateTo('nuevo-pedido');
      }
    });
  });

  container.querySelectorAll('[data-edit-client]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const c = clients.find((x) => x.id_cliente === Number(btn.dataset.editClient));
      if (c) openClientModal(c, zones, refreshApp);
    });
  });

  container.querySelectorAll('[data-hist-client]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.histClient);
      try {
        const detail = await api.getClient(id);
        openModal(`Historial de ${detail.nombre}`, `
          <div class="info-box mb-2">
            <div><strong>Tel: ${esc(detail.telefono)}</strong> · Zona ${esc(detail.nombre_zona)} (${money(detail.costo_envio)})</div>
            <div class="text-secondary mt-1">${esc(detail.direccion)}</div>
          </div>
          ${detail.historial_pedidos.length === 0 ? '<div class="empty-state">Este cliente aún no tiene pedidos.</div>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>#</th><th>Fecha</th><th>Estado</th><th class="num">Total</th></tr></thead>
                <tbody>
                  ${detail.historial_pedidos.map((p) => `
                    <tr>
                      <td class="fw-700 tabular">#${p.id_pedido}</td>
                      <td>${formatDateTime(p.fecha_hora)}</td>
                      <td><span class="badge badge-${esc(p.estado)}">${esc(statusLabel(p.estado))}</span></td>
                      <td class="num fw-700">${money(p.total)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        `);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function openClientModal(client, zones, refreshApp) {
  const isEdit = Boolean(client);
  openModal(isEdit ? 'Editar Cliente' : 'Registrar Nuevo Cliente', `
    <form id="client-modal-form">
      <div class="form-row">
        <div class="form-group">
          <label for="cm-nombre">Nombre *</label>
          <input id="cm-nombre" required value="${esc(client?.nombre || '')}" />
        </div>
        <div class="form-group">
          <label for="cm-tel">Teléfono WhatsApp *</label>
          <input id="cm-tel" required value="${esc(client?.telefono || '')}" />
        </div>
      </div>
      <div class="form-group">
        <label for="cm-dir">Dirección *</label>
        <input id="cm-dir" required value="${esc(client?.direccion || '')}" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="cm-zona">Zona de envío *</label>
          <select id="cm-zona" required>
            ${zones.map((z) => `<option value="${z.id_zona}" ${client && client.id_zona === z.id_zona ? 'selected' : ''}>${esc(z.nombre_zona)} (${money(z.costo_envio)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label for="cm-ref">Referencias</label>
          <input id="cm-ref" value="${esc(client?.referencias || '')}" />
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block mt-2">${isEdit ? 'Guardar Cambios' : 'Guardar Cliente'}</button>
    </form>
  `, (bodyEl, close) => {
    bodyEl.querySelector('#client-modal-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const payload = {
        nombre: bodyEl.querySelector('#cm-nombre').value.trim(),
        telefono: bodyEl.querySelector('#cm-tel').value.trim(),
        direccion: bodyEl.querySelector('#cm-dir').value.trim(),
        id_zona: Number(bodyEl.querySelector('#cm-zona').value),
        referencias: bodyEl.querySelector('#cm-ref').value.trim(),
      };
      try {
        if (isEdit) await api.updateClient(client.id_cliente, payload);
        else await api.createClient(payload);
        showToast(isEdit ? 'Cliente actualizado.' : 'Cliente registrado.', 'success');
        close();
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
