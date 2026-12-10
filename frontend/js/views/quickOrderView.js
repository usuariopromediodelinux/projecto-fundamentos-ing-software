import { api } from '../api.js';
import { store } from '../state.js';
import {
  esc,
  money,
  whatsAppLink,
  buildWhatsAppTicket,
  showToast,
  openModal,
} from '../utils.js';
import { openPrintPreviewModal } from '../printExport.js';

export async function renderQuickOrderView(container, refreshApp, navigateTo) {
  const [zones, products] = await Promise.all([
    api.listZones(),
    api.listProducts({ solo_disponibles: 1 }),
  ]);
  store.zones = zones;
  store.products = products;

  const categories = ['Todas', ...new Set(products.map((p) => p.categoria))];

  const draft = {
    phoneQuery: store.preselectedClient ? store.preselectedClient.telefono : '',
    client: store.preselectedClient || null,
    notFound: false,
    matches: [],
    selectedCategory: 'Todas',
    productSearch: '',
    cart: new Map(), // id_producto -> cantidad
    notasCocina: '',
    metodoPago: 'EFECTIVO',
    estadoPago: 'PENDIENTE',
    montoRecibido: '',
  };
  store.preselectedClient = null;

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h2>Nuevo Pedido Rápido</h2>
        <p>Busca al cliente por teléfono de WhatsApp, agrega platillos y obtén total y cambio al instante.</p>
      </div>
    </div>

    <div class="quick-order-layout">
      <!-- Columna Izquierda: Cliente + Menú + Notas -->
      <div style="display:flex;flex-direction:column;gap:14px;">
        <!-- 1. Búsqueda / Alta Rápida de Cliente -->
        <section class="card">
          <div class="card-header">
            <h3>1. Cliente (WhatsApp)</h3>
            <span class="text-muted">Búsqueda automática por número</span>
          </div>
          <div class="card-body">
            <div class="phone-search-bar">
              <input id="qo-phone" type="tel" placeholder="Escribe teléfono de WhatsApp (ej. 5548921034)..." value="${esc(draft.phoneQuery)}" autocomplete="off" />
              <button type="button" id="qo-btn-search" class="btn btn-primary">Buscar</button>
            </div>
            <div id="qo-client-area"></div>
          </div>
        </section>

        <!-- 2. Catálogo del Menú -->
        <section class="card">
          <div class="card-header">
            <h3>2. Selección de Platillos</h3>
            <input id="qo-prod-search" type="search" placeholder="Filtrar platillo..." style="max-width:220px;" />
          </div>
          <div class="card-body">
            <div id="qo-cat-pills" class="filter-pills">
              ${categories.map((c) => `
                <button type="button" class="pill-btn ${c === 'Todas' ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>
              `).join('')}
            </div>
            <div id="qo-menu-grid" class="menu-grid"></div>
          </div>
        </section>

        <!-- 3. Notas para Cocina -->
        <section class="card">
          <div class="card-header">
            <h3>3. Notas para Cocina</h3>
          </div>
          <div class="card-body">
            <textarea id="qo-notes" rows="2" placeholder="Ej. Sin cebolla, salsa aparte, bien dorado, cubiertos desechables..."></textarea>
          </div>
        </section>
      </div>

      <!-- Columna Derecha: Calculadora Sticky en Vivo -->
      <aside class="receipt-sticky">
        <div class="receipt-header">
          <h3>Cuenta en Vivo</h3>
          <span id="qo-item-count" class="badge badge-EN_PREPARACION">0 art.</span>
        </div>
        <div class="receipt-body">
          <div id="qo-receipt-items" class="receipt-items"></div>
          <div id="qo-receipt-totals" class="receipt-totals"></div>

          <div class="form-row mt-2">
            <div class="form-group">
              <label for="qo-pay-method">Método de pago</label>
              <select id="qo-pay-method">
                <option value="EFECTIVO">Efectivo</option>
                <option value="TRANSFERENCIA">Transferencia</option>
                <option value="TARJETA">Tarjeta</option>
              </select>
            </div>
            <div class="form-group">
              <label for="qo-pay-status">Estado de pago</label>
              <select id="qo-pay-status">
                <option value="PENDIENTE">Pendiente al entregar</option>
                <option value="PAGADO">Ya pagado</option>
              </select>
            </div>
          </div>

          <div id="qo-cash-section" class="form-group">
            <label for="qo-cash-input">¿Con cuánto paga en efectivo? (opcional)</label>
            <input id="qo-cash-input" type="number" step="0.01" min="0" placeholder="0.00 (pago exacto)" />
            <div class="quick-bills">
              <button type="button" class="btn btn-ghost btn-sm" data-bill="exact">Exacto</button>
              <button type="button" class="btn btn-ghost btn-sm" data-bill="100">$100</button>
              <button type="button" class="btn btn-ghost btn-sm" data-bill="200">$200</button>
              <button type="button" class="btn btn-ghost btn-sm" data-bill="500">$500</button>
              <button type="button" class="btn btn-ghost btn-sm" data-bill="1000">$1000</button>
            </div>
            <div id="qo-change-box" class="change-box hidden"></div>
          </div>

          <button type="button" id="qo-submit" class="btn btn-success btn-lg btn-block mt-2" disabled>
            Confirmar y Enviar a Cocina
          </button>
        </div>
      </aside>
    </div>
  `;

  const phoneInput = container.querySelector('#qo-phone');
  const searchBtn = container.querySelector('#qo-btn-search');
  const clientArea = container.querySelector('#qo-client-area');
  const prodSearch = container.querySelector('#qo-prod-search');
  const menuGrid = container.querySelector('#qo-menu-grid');
  const notesInput = container.querySelector('#qo-notes');
  const payMethodSel = container.querySelector('#qo-pay-method');
  const payStatusSel = container.querySelector('#qo-pay-status');
  const cashSection = container.querySelector('#qo-cash-section');
  const cashInput = container.querySelector('#qo-cash-input');
  const changeBox = container.querySelector('#qo-change-box');
  const submitBtn = container.querySelector('#qo-submit');

  const computeTotals = () => {
    let subtotalCents = 0;
    let totalCount = 0;
    for (const [idProd, qty] of draft.cart.entries()) {
      const prod = products.find((p) => p.id_producto === idProd);
      if (prod && qty > 0) {
        subtotalCents += Math.round(Number(prod.precio_actual) * 100) * qty;
        totalCount += qty;
      }
    }
    const envioCents = draft.client ? Math.round(Number(draft.client.costo_envio) * 100) : 0;
    const totalCents = subtotalCents + envioCents;
    return {
      subtotal: subtotalCents / 100,
      envio: envioCents / 100,
      total: totalCents / 100,
      totalCount,
    };
  };

  const renderClientArea = () => {
    if (draft.client) {
      const c = draft.client;
      clientArea.innerHTML = `
        <div class="customer-found-banner">
          <div>
            <div class="fw-700" style="font-size:15px;">${esc(c.nombre)} <span class="text-muted tabular">(${esc(c.telefono)})</span></div>
            <div class="mt-1">${esc(c.direccion)}</div>
            ${c.referencias ? `<div class="text-muted mt-1">Ref: ${esc(c.referencias)}</div>` : ''}
            <div class="mt-1">
              <span class="badge badge-ENTREGADO">Zona: ${esc(c.nombre_zona)} · Envío ${money(c.costo_envio)}</span>
            </div>
          </div>
          <button type="button" id="qo-clear-client" class="btn btn-ghost btn-sm">Cambiar</button>
        </div>
      `;
      clientArea.querySelector('#qo-clear-client').addEventListener('click', () => {
        draft.client = null;
        draft.notFound = false;
        phoneInput.value = '';
        phoneInput.focus();
        renderClientArea();
        renderReceipt();
      });
      return;
    }

    if (draft.matches.length > 0) {
      clientArea.innerHTML = `
        <div class="mt-2">
          <div class="text-muted mb-2" style="font-size:12px;">Coincidencias encontradas — haz clic para seleccionar:</div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${draft.matches.map((m) => `
              <button type="button" class="driver-chip-btn" data-pick-client="${m.id_cliente}">
                <div>
                  <div class="fw-700">${esc(m.nombre)} · <span class="tabular">${esc(m.telefono)}</span></div>
                  <div class="text-muted" style="font-size:12px;">${esc(m.direccion)} (${esc(m.nombre_zona)} · ${money(m.costo_envio)})</div>
                </div>
                <span class="badge badge-available">Usar</span>
              </button>
            `).join('')}
          </div>
        </div>
      `;
      clientArea.querySelectorAll('[data-pick-client]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.dataset.pickClient);
          draft.client = draft.matches.find((m) => m.id_cliente === id) || null;
          draft.matches = [];
          draft.notFound = false;
          if (draft.client) phoneInput.value = draft.client.telefono;
          renderClientArea();
          renderReceipt();
        });
      });
      return;
    }

    if (draft.notFound) {
      const cleanPhone = phoneInput.value.replace(/\D+/g, '');
      clientArea.innerHTML = `
        <form id="qo-quick-create" class="inline-create-box">
          <div class="fw-700 mb-2">Cliente nuevo — Alta Rápida</div>
          <div class="form-row">
            <div class="form-group">
              <label for="qc-nombre">Nombre completo *</label>
              <input id="qc-nombre" type="text" required placeholder="Ej. Ana Sofía Ruiz" />
            </div>
            <div class="form-group">
              <label for="qc-telefono">Teléfono WhatsApp *</label>
              <input id="qc-telefono" type="tel" required value="${esc(cleanPhone)}" />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label for="qc-direccion">Dirección completa *</label>
              <input id="qc-direccion" type="text" required placeholder="Calle, número, interior" />
            </div>
            <div class="form-group">
              <label for="qc-zona">Zona de envío *</label>
              <select id="qc-zona" required>
                <option value="">Selecciona zona...</option>
                ${zones.map((z) => `<option value="${z.id_zona}">${esc(z.nombre_zona)} (${money(z.costo_envio)})</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-group">
            <label for="qc-referencias">Referencias (opcional)</label>
            <input id="qc-referencias" type="text" placeholder="Color de fachada, timbre, entre calles..." />
          </div>
          <button type="submit" class="btn btn-warning">Guardar Cliente y Continuar</button>
        </form>
      `;

      const form = clientArea.querySelector('#qo-quick-create');
      form.querySelector('#qc-nombre').focus();
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          const created = await api.createClient({
            nombre: form.querySelector('#qc-nombre').value.trim(),
            telefono: form.querySelector('#qc-telefono').value.trim(),
            direccion: form.querySelector('#qc-direccion').value.trim(),
            referencias: form.querySelector('#qc-referencias').value.trim(),
            id_zona: Number(form.querySelector('#qc-zona').value),
          });
          draft.client = created;
          draft.notFound = false;
          phoneInput.value = created.telefono;
          showToast(`Cliente ${created.nombre} registrado.`, 'success');
          renderClientArea();
          renderReceipt();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      return;
    }

    clientArea.innerHTML = `<div class="text-muted mt-2" style="font-size:12.5px;">Ingresa el teléfono del cliente para autocompletar dirección y costo de envío.</div>`;
  };

  const renderMenu = () => {
    const q = draft.productSearch.trim().toLowerCase();
    const visible = products.filter((p) => {
      if (draft.selectedCategory !== 'Todas' && p.categoria !== draft.selectedCategory) return false;
      if (q && !p.nombre.toLowerCase().includes(q) && !p.categoria.toLowerCase().includes(q)) return false;
      return true;
    });

    if (visible.length === 0) {
      menuGrid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No se encontraron platillos disponibles.</div>`;
      return;
    }

    menuGrid.innerHTML = visible.map((p) => {
      const qty = draft.cart.get(p.id_producto) || 0;
      return `
        <div class="menu-item-card ${qty > 0 ? 'in-cart' : ''}">
          <div>
            <div class="menu-item-cat">${esc(p.categoria)}</div>
            <div class="menu-item-name">${esc(p.nombre)}</div>
          </div>
          <div class="menu-item-bottom">
            <span class="menu-item-price">${money(p.precio_actual)}</span>
            <div class="stepper">
              <button type="button" data-dec="${p.id_producto}" aria-label="Quitar">−</button>
              <span class="qty">${qty}</span>
              <button type="button" data-inc="${p.id_producto}" aria-label="Agregar">+</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    menuGrid.querySelectorAll('[data-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.inc);
        draft.cart.set(id, (draft.cart.get(id) || 0) + 1);
        renderMenu();
        renderReceipt();
      });
    });
    menuGrid.querySelectorAll('[data-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.dec);
        const cur = draft.cart.get(id) || 0;
        if (cur <= 1) draft.cart.delete(id);
        else draft.cart.set(id, cur - 1);
        renderMenu();
        renderReceipt();
      });
    });
  };

  const renderReceipt = () => {
    const { subtotal, envio, total, totalCount } = computeTotals();
    container.querySelector('#qo-item-count').textContent = `${totalCount} art.`;

    const itemsBox = container.querySelector('#qo-receipt-items');
    if (draft.cart.size === 0) {
      itemsBox.innerHTML = `<div class="text-muted" style="text-align:center;padding:16px 0;">Agrega productos del menú</div>`;
    } else {
      const rows = [];
      for (const [idProd, qty] of draft.cart.entries()) {
        const p = products.find((x) => x.id_producto === idProd);
        if (!p) continue;
        rows.push(`
          <div class="receipt-line">
            <span><strong>${qty}×</strong> ${esc(p.nombre)}</span>
            <span class="tabular fw-600">${money(Number(p.precio_actual) * qty)}</span>
          </div>
        `);
      }
      itemsBox.innerHTML = rows.join('');
    }

    container.querySelector('#qo-receipt-totals').innerHTML = `
      <div class="receipt-row">
        <span class="text-secondary">Subtotal</span>
        <span class="tabular fw-600">${money(subtotal)}</span>
      </div>
      <div class="receipt-row">
        <span class="text-secondary">Envío ${draft.client ? `(${esc(draft.client.nombre_zona)})` : '(selecciona cliente)'}</span>
        <span class="tabular fw-600">${money(envio)}</span>
      </div>
      <div class="receipt-row grand-total">
        <span>Total Final</span>
        <span class="tabular">${money(total)}</span>
      </div>
    `;

    // Cambio en efectivo
    let cashValid = true;
    if (draft.metodoPago === 'EFECTIVO') {
      cashSection.classList.remove('hidden');
      const rec = Number(cashInput.value || 0);
      if (rec > 0 && total > 0) {
        changeBox.classList.remove('hidden');
        const diff = rec - total;
        if (diff < -0.001) {
          cashValid = false;
          changeBox.className = 'change-box insufficient';
          changeBox.innerHTML = `<span>Faltan ${money(Math.abs(diff))}</span><span>Efectivo insuficiente</span>`;
        } else {
          changeBox.className = 'change-box';
          changeBox.innerHTML = `<span>Cambio a llevar</span><span class="tabular">${money(Math.max(0, diff))}</span>`;
        }
      } else {
        changeBox.classList.add('hidden');
      }
    } else {
      cashSection.classList.add('hidden');
      changeBox.classList.add('hidden');
    }

    submitBtn.disabled = !(draft.client && draft.cart.size > 0 && cashValid);
  };

  const performLookup = async () => {
    const raw = phoneInput.value.trim();
    if (raw.replace(/\D+/g, '').length < 4) {
      draft.client = null;
      draft.matches = [];
      draft.notFound = false;
      renderClientArea();
      renderReceipt();
      return;
    }
    try {
      const res = await api.lookupClientByPhone(raw);
      if (res.found && res.cliente) {
        draft.client = res.cliente;
        draft.matches = [];
        draft.notFound = false;
      } else if (res.matches && res.matches.length > 0) {
        draft.client = null;
        draft.matches = res.matches;
        draft.notFound = false;
      } else {
        draft.client = null;
        draft.matches = [];
        draft.notFound = true;
      }
      renderClientArea();
      renderReceipt();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  let phoneTimer = null;
  phoneInput.addEventListener('input', () => {
    clearTimeout(phoneTimer);
    if (draft.client && phoneInput.value.replace(/\D+/g, '') !== draft.client.telefono) {
      draft.client = null;
    }
    phoneTimer = setTimeout(performLookup, 350);
  });
  phoneInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(phoneTimer);
      performLookup();
    }
  });
  searchBtn.addEventListener('click', performLookup);

  container.querySelectorAll('#qo-cat-pills .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('#qo-cat-pills .pill-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      draft.selectedCategory = btn.dataset.cat;
      renderMenu();
    });
  });

  prodSearch.addEventListener('input', () => {
    draft.productSearch = prodSearch.value;
    renderMenu();
  });

  notesInput.addEventListener('input', () => {
    draft.notasCocina = notesInput.value;
  });

  payMethodSel.addEventListener('change', () => {
    draft.metodoPago = payMethodSel.value;
    if (draft.metodoPago !== 'EFECTIVO') {
      cashInput.value = '';
    }
    renderReceipt();
  });

  payStatusSel.addEventListener('change', () => {
    draft.estadoPago = payStatusSel.value;
  });

  cashInput.addEventListener('input', renderReceipt);
  container.querySelectorAll('[data-bill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { total } = computeTotals();
      cashInput.value = btn.dataset.bill === 'exact' ? total.toFixed(2) : btn.dataset.bill;
      renderReceipt();
    });
  });

  submitBtn.addEventListener('click', async () => {
    if (!draft.client || draft.cart.size === 0) return;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Guardando pedido...';

    const items = [];
    for (const [id_producto, cantidad] of draft.cart.entries()) {
      items.push({ id_producto, cantidad });
    }

    try {
      const created = await api.createOrder({
        id_cliente: draft.client.id_cliente,
        notas_cocina: draft.notasCocina.trim() || null,
        items,
        pago: {
          metodo_pago: draft.metodoPago,
          estado_pago: draft.estadoPago,
          monto_recibido: draft.metodoPago === 'EFECTIVO' ? Number(cashInput.value || 0) : 0,
        },
      });

      showToast(`Pedido #${created.id_pedido} creado y enviado a cocina.`, 'success');
      store.dispatch.selectedOrderId = created.id_pedido;
      store.dispatch.filter = 'ACTIVOS';

      const ticket = buildWhatsAppTicket(created);
      const waHref = whatsAppLink(created.cliente.telefono, ticket);

      openModal(`Pedido #${created.id_pedido} Registrado`, `
        <p class="text-secondary" style="margin-top:0;">El pedido ya aparece en la pantalla de Cocina (KDS). Comparte el resumen por WhatsApp:</p>
        <pre class="ticket-pre">${esc(ticket)}</pre>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a href="${esc(waHref)}" target="_blank" rel="noopener" class="btn btn-whatsapp">Enviar por WhatsApp</a>
          <button type="button" id="modal-copy-ticket" class="btn btn-ghost">Copiar Texto</button>
          <button type="button" id="modal-print-ticket" class="btn btn-ghost">Imprimir Ticket</button>
          <button type="button" id="modal-go-dispatch" class="btn btn-primary" style="margin-left:auto;">Ir a Despacho</button>
        </div>
      `, (bodyEl, close) => {
        bodyEl.querySelector('#modal-copy-ticket').addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(ticket);
            showToast('Ticket copiado.', 'success');
          } catch {
            showToast('No se pudo copiar.', 'error');
          }
        });
        bodyEl.querySelector('#modal-print-ticket').addEventListener('click', () => {
          openPrintPreviewModal(created, 'cliente');
        });
        bodyEl.querySelector('#modal-go-dispatch').addEventListener('click', () => {
          close();
          navigateTo('despacho');
        });
      });

      await refreshApp();
    } catch (err) {
      showToast(err.message, 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirmar y Enviar a Cocina';
    }
  });

  renderClientArea();
  renderMenu();
  renderReceipt();
  phoneInput.focus();
}
