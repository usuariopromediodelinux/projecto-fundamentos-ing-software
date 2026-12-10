# Pedidos Comida — Sistema de Gestión de Pedidos y Despacho

Aplicación web *full-stack* (Frontend estilo **Shipday** + API REST en **PHP 8+ con PDO** + **MySQL / MariaDB**) diseñada para negocios de comida casera a domicilio que reciben pedidos por **WhatsApp**.

Toda la arquitectura, base de datos, reglas de negocio e interfaz están documentadas y verificadas bajo el estándar **IEEE-830 (SRS)** en [docs/SRS_IEEE830.md](docs/SRS_IEEE830.md).

---

## Características Principales

- **Toma Rápida de Pedidos por WhatsApp (`Alt + N`):** Busca clientes por número telefónico, autocompleta dirección y tarifa de envío (o permite alta rápida en línea), calcula subtotal + envío + cambio en efectivo al instante y genera un ticket listo para copiar o enviar por `wa.me`.
- **Tablero Central de Despacho (Estilo Shipday):** Barra superior con 5 KPIs en vivo, cola filtrable a la izquierda y panel de detalle a la derecha con enlaces directos a WhatsApp y Google Maps (sin llaves de API de pago), desglose y asignación de repartidor disponible en un clic.
- **Pantalla de Cocina (KDS):** Tarjetas de alta visibilidad ordenadas cronológicamente (`PENDIENTE` y `EN_PREPARACION`), resaltado de `notas_cocina` y avance de estado en un clic.
- **Repartidores y Entregas:** Control de disponibilidad, filtro por repartidor, visualización clara de efectivo a cobrar y cambio a llevar, y confirmación de entrega y liquidación de pago.
- **Integridad Financiera y Máquina de Estados en Servidor:**
  - Transacciones ACID en `POST /api/pedidos`, asignación de repartidor y confirmación de entrega.
  - Congelación (*snapshot*) de precios (`producto.precio_actual`) y tarifa de envío (`zona_envio.costo_envio`).
  - Respeto absoluto a columnas generadas (`subtotal_linea`, `pedido.total`), triggers de `pedido.subtotal` y `ON DELETE RESTRICT` (baja lógica con `activo = 0` / `disponible = 0`).
  - Bloqueo en servidor (`409 Conflict`) de transiciones ilegales o edición de pedidos `ENTREGADO` / `CANCELADO`.
- **Reportes, Impresión y Exportación CSV:**
  - Resumen por rango de fechas, ventas cerradas, pedidos por estado, desglose por método de pago y productos más vendidos.
  - **Impresión dedicada (`@media print`):** Vista previa e impresión de **Ticket Cliente (80mm)**, **Comanda de Cocina** (sin precios, cantidades grandes y notas resaltadas) y **Reporte de Ventas** en formato carta/A4.
  - **Exportación CSV compatible con Excel (UTF-8 con BOM):** Descarga directa desde **Reportes** (ventas y top productos vía API PHP), **Despacho**, **Repartidores** (hoja de entregas con efectivo y cambio), **Clientes**, **Menú** y **Zonas**.

---

## Galería de Vistas (Demo)

| Inicio de Sesión | Tablero Central de Despacho |
|---|---|
| ![Inicio de Sesión](docs/screenshots/01_login.png) | ![Despacho](docs/screenshots/02_despacho.png) |

| Ticket Cliente (80mm) | Comanda de Cocina |
|---|---|
| ![Ticket Cliente 80mm](docs/screenshots/03_ticket_cliente_80mm.png) | ![Comanda de Cocina](docs/screenshots/04_comanda_cocina.png) |

| Nuevo Pedido Rápido (WhatsApp) | Pantalla de Cocina (KDS) |
|---|---|
| ![Nuevo Pedido Rápido](docs/screenshots/05_nuevo_pedido_rapido.png) | ![Cocina KDS](docs/screenshots/06_cocina_kds.png) |

| Repartidores y Entregas | Menú, Zonas y Usuarios |
|---|---|
| ![Repartidores](docs/screenshots/07_repartidores.png) | ![Menú y Zonas](docs/screenshots/08_menu_y_zonas.png) |

| Directorio de Clientes | Reportes de Ventas e Historial |
|---|---|
| ![Clientes](docs/screenshots/09_clientes.png) | ![Reportes](docs/screenshots/10_reportes.png) |

---

## Estructura del Proyecto

```text
pedidos_comida/
├── docs/
│   └── SRS_IEEE830.md         # Especificación completa IEEE-830 y Matriz de Trazabilidad
├── sql/
│   ├── schema.sql             # Contrato exacto: 8 tablas + 2 columnas generadas + 3 triggers
│   └── seed.sql               # Zonas, menú, usuarios (bcrypt), repartidores, clientes y pedidos
├── backend/
│   ├── .env.example           # Plantilla de variables de entorno
│   ├── .env                   # Configuración local
│   ├── router.php             # Enrutador para servidor embebido de PHP (sirve frontend + /api)
│   ├── api/index.php          # Front-controller REST JSON ({ ok, data, error })
│   ├── config/                # env.php, database.php (PDO), bootstrap.php
│   └── src/
│       ├── Core/              # Auth (HMAC-SHA256 + RBAC), Router, Request, Response, ApiException
│       ├── Services/          # CalculationService, OrderStateMachine, OrderService
│       └── Controllers/       # 8 controladores REST por recurso
└── frontend/
    ├── index.html             # App Shell + Login
    ├── css/styles.css         # Estilos responsivos inspirados en Shipday
    └── js/                    # Módulos ES6 (api, state, utils, app y 7 vistas)
```

---

## Requisitos Previos

- **PHP 8.1+** con extensión `pdo_mysql` habilitada.
- **MySQL 8.0+** o **MariaDB 10.4+** con motor `InnoDB`.
- Navegador web moderno (Chrome, Firefox, Edge o Safari).

---

## Instalación y Puesta en Marcha

### 1. Crear la Base de Datos y Cargar Datos de Ejemplo
Ejecuta primero el esquema y luego los datos semilla:

```bash
mariadb -u root -p < sql/schema.sql
mariadb -u root -p < sql/seed.sql
```

*(Si usas MySQL en lugar de MariaDB, reemplaza `mariadb` por `mysql`.)*

### 2. Configurar Variables de Entorno
Copia la plantilla si aún no tienes `backend/.env` y ajusta credenciales de BD y clave secreta:

```bash
cp backend/.env.example backend/.env
```

Variables principales en `backend/.env`:
- `DB_HOST`, `DB_PORT`, `DB_SOCKET` (opcional), `DB_NAME=pedidos_comida`, `DB_USER`, `DB_PASS`
- `APP_SECRET` (clave de al menos 32 caracteres para firmar los tokens de sesión)

### 3. Iniciar el Servidor Web + API REST
Desde la carpeta `pedidos_comida/`:

```bash
php -d extension=pdo_mysql -S 127.0.0.1:8080 -t frontend backend/router.php
```

> **Nota (Arch Linux y sistemas con extensiones desactivadas por defecto):** El parámetro `-d extension=pdo_mysql` carga el controlador PDO MySQL al vuelo. Si prefieres no escribirlo cada vez, descomenta `extension=pdo_mysql` en `/etc/php/php.ini`.

Abre en tu navegador: **http://127.0.0.1:8080**

---

## Credenciales de Prueba (Semilla)

| Rol | Usuario | Contraseña | Acceso Principal |
|---|---|---|---|
| **Encargado** | `encargado` | `encargado123` | Despacho, Nuevo Pedido Rápido, Cocina, Repartidores, Menú/Zonas, Clientes y Reportes |
| **Cocina (KDS)** | `cocina` | `cocina123` | Pantalla de Cocina (KDS) y avance `PENDIENTE → EN_PREPARACION → LISTO` |
| **Administrador** | `admin` | `admin123` | Acceso total + gestión de cuentas internas (`usuario`) |

---

## Referencia Rápida de la API REST

Todas las respuestas siguen el formato JSON:

```json
{
  "ok": true,
  "data": { },
  "error": null
}
```

| Método | Ruta | Roles | Descripción |
|---|---|---|---|
| `POST` | `/api/auth/login` | Público | Inicia sesión y devuelve token Bearer + datos del usuario |
| `GET` | `/api/auth/me` | Autenticado | Devuelve el usuario actual |
| `GET` | `/api/kpis` | Autenticado | Contadores en vivo del tablero superior |
| `GET` | `/api/pedidos` | Autenticado | Lista pedidos (`?vista=activos\|cocina\|entregas`, `?estado=`, `?q=`, `?id_repartidor=`) |
| `POST` | `/api/pedidos` | `ENCARGADO`, `ADMIN` | Crea pedido transaccional con snapshot de precios y pago inicial |
| `GET` | `/api/pedidos/{id}` | Autenticado | Detalle completo del pedido |
| `PATCH` | `/api/pedidos/{id}/estado` | Según máquina de estados | Transiciona a `EN_PREPARACION`, `LISTO` o `CANCELADO` |
| `PATCH` | `/api/pedidos/{id}/asignar-repartidor` | `ENCARGADO`, `ADMIN` | Asigna repartidor disponible (`LISTO → EN_CAMINO`) |
| `PATCH` | `/api/pedidos/{id}/entregar` | `ENCARGADO`, `ADMIN` | Confirma entrega y liquida pago (`EN_CAMINO → ENTREGADO`) |
| `GET` | `/api/clientes` | `ENCARGADO`, `ADMIN` | Búsqueda rápida `?telefono=...` o directorio `?q=...` |
| `POST` / `PUT` | `/api/clientes` / `/api/clientes/{id}` | `ENCARGADO`, `ADMIN` | Alta rápida y edición de clientes |
| `GET` / `POST` / `PUT` | `/api/productos` | `GET`: Todos; escritura: `ENCARGADO`, `ADMIN` | Catálogo de menú y precios |
| `PATCH` | `/api/productos/{id}/disponibilidad` | `ENCARGADO`, `ADMIN` | Baja/alta lógica (`disponible = 0/1`) |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/zonas` | `ENCARGADO`, `ADMIN` (`DELETE`: `ADMIN`) | Tarifas de envío por zona |
| `GET` / `POST` / `PUT` / `PATCH` | `/api/repartidores` | `ENCARGADO`, `ADMIN` | Gestión y disponibilidad de repartidores |
| `GET` / `POST` / `PATCH` | `/api/usuarios` | `ADMIN` | Administración de cuentas internas (`activo = 0/1`) |
| `GET` | `/api/reportes/resumen` | `ENCARGADO`, `ADMIN` | Resumen de ventas por rango `?desde=YYYY-MM-DD&hasta=YYYY-MM-DD` |
| `GET` | `/api/reportes/exportar-csv` | `ENCARGADO`, `ADMIN` | Descarga archivo CSV UTF-8 con BOM (`?tipo=historial\|productos&desde=...&hasta=...`) |
