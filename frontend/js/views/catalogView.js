import { api } from '../api.js';
import { hasRole } from '../state.js';
import { esc, money, todayISO, showToast, openModal } from '../utils.js';
import { downloadCsv } from '../printExport.js';

let activeTab = 'productos';

export async function renderCatalogView(container, refreshApp) {
  const isAdmin = hasRole('ADMIN');
  if (activeTab === 'usuarios' && !isAdmin) activeTab = 'productos';

  const [products, zones, users] = await Promise.all([
    api.listProducts(),
    api.listZones(),
    isAdmin ? api.listUsers() : Promise.resolve([]),
  ]);

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h2>Menú, Zonas de Envío${isAdmin ? ' y Usuarios' : ''}</h2>
        <p>Los cambios de precio o tarifas aplican solo a pedidos nuevos; el historial previo permanece intacto.</p>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        ${activeTab === 'productos' ? `<button type="button" id="btn-export-products" class="btn btn-ghost">Exportar Menú CSV</button><button type="button" id="btn-add-product" class="btn btn-primary">Nuevo Platillo</button>` : ''}
        ${activeTab === 'zonas' ? `<button type="button" id="btn-export-zones" class="btn btn-ghost">Exportar Zonas CSV</button><button type="button" id="btn-add-zone" class="btn btn-primary">Nueva Zona</button>` : ''}
        ${activeTab === 'usuarios' && isAdmin ? `<button type="button" id="btn-add-user" class="btn btn-primary">Nuevo Usuario</button>` : ''}
      </div>
    </div>

    <div class="tabs">
      <button type="button" class="tab-btn ${activeTab === 'productos' ? 'active' : ''}" data-tab="productos">Menú (${products.length})</button>
      <button type="button" class="tab-btn ${activeTab === 'zonas' ? 'active' : ''}" data-tab="zonas">Zonas de Envío (${zones.length})</button>
      ${isAdmin ? `<button type="button" class="tab-btn ${activeTab === 'usuarios' ? 'active' : ''}" data-tab="usuarios">Usuarios (${users.length})</button>` : ''}
    </div>

    <div class="card">
      ${activeTab === 'productos' ? renderProductsTable(products) : ''}
      ${activeTab === 'zonas' ? renderZonesTable(zones, isAdmin) : ''}
      ${activeTab === 'usuarios' && isAdmin ? renderUsersTable(users) : ''}
    </div>
  `;

  container.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab;
      renderCatalogView(container, refreshApp);
    });
  });

  // Acciones de Productos
  const exportProdBtn = container.querySelector('#btn-export-products');
  if (exportProdBtn) {
    exportProdBtn.addEventListener('click', () => {
      downloadCsv(
        `catalogo_menu_${todayISO()}.csv`,
        ['ID Producto', 'Nombre', 'Categoría', 'Precio Actual', 'Disponible'],
        products.map((p) => [p.id_producto, p.nombre, p.categoria, p.precio_actual, p.disponible ? 'SI' : 'NO'])
      );
    });
  }

  const addProdBtn = container.querySelector('#btn-add-product');
  if (addProdBtn) addProdBtn.addEventListener('click', () => openProductModal(null, refreshApp));

  container.querySelectorAll('[data-edit-product]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = products.find((x) => x.id_producto === Number(btn.dataset.editProduct));
      if (p) openProductModal(p, refreshApp);
    });
  });

  container.querySelectorAll('[data-toggle-product]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.toggleProduct);
      const next = btn.dataset.next === '1';
      try {
        await api.toggleProduct(id, next);
        showToast(next ? 'Producto activado en menú.' : 'Producto desactivado (baja lógica).', 'success');
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Acciones de Zonas
  const exportZoneBtn = container.querySelector('#btn-export-zones');
  if (exportZoneBtn) {
    exportZoneBtn.addEventListener('click', () => {
      downloadCsv(
        `zonas_envio_${todayISO()}.csv`,
        ['ID Zona', 'Nombre Zona', 'Costo Envío', 'Clientes Asociados'],
        zones.map((z) => [z.id_zona, z.nombre_zona, z.costo_envio, z.total_clientes])
      );
    });
  }

  const addZoneBtn = container.querySelector('#btn-add-zone');
  if (addZoneBtn) addZoneBtn.addEventListener('click', () => openZoneModal(null, refreshApp));

  container.querySelectorAll('[data-edit-zone]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const z = zones.find((x) => x.id_zona === Number(btn.dataset.editZone));
      if (z) openZoneModal(z, refreshApp);
    });
  });

  container.querySelectorAll('[data-del-zone]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.delZone);
      if (!window.confirm('¿Eliminar esta zona de envío? (Solo permitido si no tiene clientes asignados)')) return;
      try {
        await api.deleteZone(id);
        showToast('Zona eliminada.', 'success');
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Acciones de Usuarios (Admin)
  const addUserBtn = container.querySelector('#btn-add-user');
  if (addUserBtn) addUserBtn.addEventListener('click', () => openUserModal(refreshApp));

  container.querySelectorAll('[data-toggle-user]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.toggleUser);
      const next = btn.dataset.next === '1';
      try {
        await api.toggleUser(id, next);
        showToast(next ? 'Usuario reactivado.' : 'Usuario desactivado (baja lógica).', 'success');
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function renderProductsTable(products) {
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Platillo</th>
            <th>Categoría</th>
            <th class="num">Precio Actual</th>
            <th>Estado</th>
            <th class="num">Acciones</th>
          </tr>
        </thead>
        <tbody>
          ${products.map((p) => `
            <tr>
              <td class="fw-600">${esc(p.nombre)}</td>
              <td>${esc(p.categoria)}</td>
              <td class="num fw-700">${money(p.precio_actual)}</td>
              <td>
                <span class="badge ${p.disponible ? 'badge-available' : 'badge-busy'}">
                  ${p.disponible ? 'Disponible' : 'No disponible'}
                </span>
              </td>
              <td class="num">
                <button type="button" class="btn btn-ghost btn-sm" data-edit-product="${p.id_producto}">Editar</button>
                <button type="button" class="btn btn-ghost btn-sm" data-toggle-product="${p.id_producto}" data-next="${p.disponible ? '0' : '1'}">
                  ${p.disponible ? 'Desactivar' : 'Activar'}
                </button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderZonesTable(zones, isAdmin) {
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Zona de Envío</th>
            <th class="num">Tarifa de Envío</th>
            <th class="num">Clientes Asociados</th>
            <th class="num">Acciones</th>
          </tr>
        </thead>
        <tbody>
          ${zones.map((z) => `
            <tr>
              <td class="fw-600">${esc(z.nombre_zona)}</td>
              <td class="num fw-700">${money(z.costo_envio)}</td>
              <td class="num">${z.total_clientes}</td>
              <td class="num">
                <button type="button" class="btn btn-ghost btn-sm" data-edit-zone="${z.id_zona}">Editar Tarifa</button>
                ${isAdmin ? `<button type="button" class="btn btn-danger-outline btn-sm" data-del-zone="${z.id_zona}">Eliminar</button>` : ''}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderUsersTable(users) {
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Nombre</th>
            <th>Usuario</th>
            <th>Rol</th>
            <th>Estado</th>
            <th class="num">Acciones</th>
          </tr>
        </thead>
        <tbody>
          ${users.map((u) => `
            <tr>
              <td class="fw-600">${esc(u.nombre)}</td>
              <td class="tabular">${esc(u.username)}</td>
              <td><span class="badge badge-EN_PREPARACION">${esc(u.rol)}</span></td>
              <td>
                <span class="badge ${u.activo ? 'badge-available' : 'badge-busy'}">
                  ${u.activo ? 'Activo' : 'Desactivado'}
                </span>
              </td>
              <td class="num">
                <button type="button" class="btn btn-ghost btn-sm" data-toggle-user="${u.id_usuario}" data-next="${u.activo ? '0' : '1'}">
                  ${u.activo ? 'Desactivar' : 'Reactivar'}
                </button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function openProductModal(product, refreshApp) {
  const isEdit = Boolean(product);
  openModal(isEdit ? 'Editar Platillo' : 'Nuevo Platillo', `
    <form id="prod-form">
      <div class="form-group">
        <label for="pf-nombre">Nombre del platillo *</label>
        <input id="pf-nombre" required value="${esc(product?.nombre || '')}" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="pf-cat">Categoría *</label>
          <input id="pf-cat" required value="${esc(product?.categoria || 'Platos Fuertes')}" list="cat-suggestions" />
          <datalist id="cat-suggestions">
            <option value="Platos Fuertes"></option>
            <option value="Antojitos"></option>
            <option value="Bebidas"></option>
            <option value="Postres"></option>
          </datalist>
        </div>
        <div class="form-group">
          <label for="pf-precio">Precio actual ($) *</label>
          <input id="pf-precio" type="number" step="0.01" min="0" required value="${esc(product?.precio_actual || '')}" />
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block mt-2">${isEdit ? 'Guardar Cambios' : 'Crear Platillo'}</button>
    </form>
  `, (bodyEl, close) => {
    bodyEl.querySelector('#prod-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const payload = {
        nombre: bodyEl.querySelector('#pf-nombre').value.trim(),
        categoria: bodyEl.querySelector('#pf-cat').value.trim(),
        precio_actual: Number(bodyEl.querySelector('#pf-precio').value),
        disponible: product ? product.disponible : true,
      };
      try {
        if (isEdit) await api.updateProduct(product.id_producto, payload);
        else await api.createProduct(payload);
        showToast(isEdit ? 'Platillo actualizado.' : 'Platillo agregado al menú.', 'success');
        close();
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function openZoneModal(zone, refreshApp) {
  const isEdit = Boolean(zone);
  openModal(isEdit ? 'Editar Zona de Envío' : 'Nueva Zona de Envío', `
    <form id="zone-form">
      <div class="form-group">
        <label for="zf-nombre">Nombre de la zona *</label>
        <input id="zf-nombre" required value="${esc(zone?.nombre_zona || '')}" />
      </div>
      <div class="form-group">
        <label for="zf-costo">Costo de envío ($) *</label>
        <input id="zf-costo" type="number" step="0.01" min="0" required value="${esc(zone?.costo_envio || '0.00')}" />
      </div>
      <button type="submit" class="btn btn-primary btn-block mt-2">${isEdit ? 'Guardar Tarifa' : 'Crear Zona'}</button>
    </form>
  `, (bodyEl, close) => {
    bodyEl.querySelector('#zone-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const payload = {
        nombre_zona: bodyEl.querySelector('#zf-nombre').value.trim(),
        costo_envio: Number(bodyEl.querySelector('#zf-costo').value),
      };
      try {
        if (isEdit) await api.updateZone(zone.id_zona, payload);
        else await api.createZone(payload);
        showToast(isEdit ? 'Zona actualizada.' : 'Zona creada.', 'success');
        close();
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function openUserModal(refreshApp) {
  openModal('Nuevo Usuario Interno', `
    <form id="user-form">
      <div class="form-group">
        <label for="uf-nombre">Nombre completo *</label>
        <input id="uf-nombre" required />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="uf-username">Username *</label>
          <input id="uf-username" required />
        </div>
        <div class="form-group">
          <label for="uf-rol">Rol *</label>
          <select id="uf-rol" required>
            <option value="ENCARGADO">ENCARGADO</option>
            <option value="COCINA">COCINA</option>
            <option value="ADMIN">ADMIN</option>
          </select>
        </div>
      </div>
      <div class="form-group">
        <label for="uf-pass">Contraseña (mín. 6 caracteres) *</label>
        <input id="uf-pass" type="password" minlength="6" required />
      </div>
      <button type="submit" class="btn btn-primary btn-block mt-2">Crear Usuario</button>
    </form>
  `, (bodyEl, close) => {
    bodyEl.querySelector('#user-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await api.createUser({
          nombre: bodyEl.querySelector('#uf-nombre').value.trim(),
          username: bodyEl.querySelector('#uf-username').value.trim(),
          rol: bodyEl.querySelector('#uf-rol').value,
          password: bodyEl.querySelector('#uf-pass').value,
        });
        showToast('Usuario interno creado.', 'success');
        close();
        await refreshApp();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
