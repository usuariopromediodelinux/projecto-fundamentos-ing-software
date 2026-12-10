# Especificación de Requisitos de Software (SRS) — Estándar IEEE-830

**Proyecto:** Sistema de Gestión de Pedidos, Despacho y Ventas a Domicilio (`pedidos_comida`)  
**Versión:** 1.0  
**Fecha:** 2026-12-10  
**Estándar de Referencia:** IEEE Std 830-1998  
**Arquitectura:** Aplicación Web SPA (HTML5 / CSS3 / ES6) + API REST PHP 8+ (PDO) + MySQL/MariaDB (`InnoDB`, `utf8mb4_unicode_ci`)

---

## 1. Introducción

### 1.1 Propósito
Este documento especifica de forma completa, verificable y trazable los requisitos funcionales, no funcionales, de interfaz y de datos del sistema **`pedidos_comida`**. Sirve como contrato técnico entre la operación del negocio (toma de pedidos por WhatsApp, cocina y reparto) y la implementación del software.

### 1.2 Alcance del Producto
`pedidos_comida` es una plataforma web centralizada de despacho de comida a domicilio inspirada en **Shipday**, diseñada para negocios de comida casera que reciben pedidos de clientes por **WhatsApp**. El sistema cubre todo el ciclo de vida del pedido:

1. Búsqueda ultrarrápida o registro de clientes por número de WhatsApp con asignación automática de tarifa de envío por zona.
2. Captura ágil de productos del menú con cálculo automático de subtotal, envío, total final y cambio en efectivo.
3. Monitoreo en tiempo real para cocina mediante pantalla **KDS (Kitchen Display System)**.
4. Tablero central de despacho con asignación de repartidores disponibles, enlaces rápidos a WhatsApp y Google Maps, y control estricto de transiciones de estado.
5. Confirmación de entrega y cobro, preservando cada venta completada o cancelada como registro histórico auditable.
6. Reportes de ventas por rango de fechas, distribución de pedidos por estado y productos más vendidos.

### 1.3 Definiciones, Acrónimos y Abreviaturas

| Término | Definición |
|---|---|
| **SRS** | *Software Requirements Specification* (Especificación de Requisitos de Software). |
| **KDS** | *Kitchen Display System* (Pantalla digital de órdenes en cocina). |
| **RBAC** | *Role-Based Access Control* (Control de acceso basado en roles: `ADMIN`, `ENCARGADO`, `COCINA`). |
| **Snapshot (Congelación de precio)** | Copia del precio vigente (`producto.precio_actual`) y tarifa de envío (`zona_envio.costo_envio`) al momento de crear el pedido para proteger el historial financiero ante futuros cambios de tarifas. |
| **Columna Generada (`GENERATED STORED`)** | Columna calculada y almacenada automáticamente por el motor MySQL/MariaDB (`detalle_pedido.subtotal_linea` y `pedido.total`). Nunca se escribe desde PHP. |
| **Trigger** | Disparador automático en base de datos que recalcula `pedido.subtotal` tras insertar, actualizar o eliminar líneas en `detalle_pedido`. |
| **Baja Lógica** | Desactivación de un registro (`activo = 0` o `disponible = 0`) en lugar de eliminarlo físicamente, respetando las llaves foráneas `ON DELETE RESTRICT`. |

### 1.4 Documentos y Artefactos de Referencia
1. Estándar IEEE Std 830-1998 (*IEEE Recommended Practice for Software Requirements Specifications*).
2. Diagramas UML del proyecto:
   - **UML-1:** Diagrama de Casos de Uso (*Sistema de Gestión de Pedidos y Ventas*).
   - **UML-2:** Diagrama de Clases del Dominio (8 entidades y sus relaciones).
   - **UML-3:** Diagrama de Actividades con carriles (*Cliente WhatsApp, Encargado, Sistema, Cocina, Repartidor*).
   - **UML-4:** Diagrama de Máquina de Estados del Pedido.
   - **UML-5:** Diagrama de Componentes por Capas (Presentación, Lógica de Negocio, Persistencia).
   - **UML-6:** Diagrama de Secuencia (*Registro de Pedido desde WhatsApp*).
3. Contrato de Base de Datos SQL (`sql/schema.sql`) con 8 tablas y 3 disparadores (`triggers`).

---

## 2. Descripción General

### 2.1 Perspectiva del Producto
El sistema sigue una arquitectura en tres capas desacopladas (conforme a **UML-5**):

- **Canal Externo:** Mensajería WhatsApp (el cliente solicita su comida externamente y el encargado captura el pedido en el sistema).
- **Capa de Presentación (Frontend):** Interfaz web moderna estilo Shipday en HTML5, CSS3 y módulos ES6 sin pasos de compilación pesados, compuesta por:
  - Tablero Central de Despacho (`Despacho`)
  - Toma Rápida de Pedidos (`Nuevo Pedido Rápido`)
  - Pantalla de Cocina (`Cocina / KDS`)
  - Gestión de Entregas y Repartidores (`Repartidores`)
  - Administración de Catálogos (`Menú y Zonas`, `Clientes`)
  - Módulo Analítico (`Reportes`)
- **Capa de Lógica de Negocio (Backend PHP 8+):** API REST JSON detrás de un *front controller* (`backend/api/index.php`) con servicios dedicados:
  - `CalculationService` (*Motor de Cálculo*)
  - `OrderStateMachine` (*Módulo de Cocina y Estados*)
  - `OrderService` (*Módulo de Ventas, Pedidos y Entregas*)
  - Controladores REST para `I_Pedidos`, `I_Catalogo` e `I_Reportes`.
- **Capa de Persistencia:** Acceso mediante **PDO** con sentencias preparadas nativas hacia **MySQL / MariaDB** (`pedidos_comida`).

### 2.2 Clases de Usuarios y Roles

| Actor / Rol | Rol en BD (`usuario.rol`) | Responsabilidades Principales |
|---|---|---|
| **Administrador** | `ADMIN` | Acceso total al sistema: gestión de usuarios internos, menús, zonas, clientes, repartidores, despacho, cocina y reportes. |
| **Encargado (Despachador)** | `ENCARGADO` | Atiende pedidos de WhatsApp, busca/registra clientes, crea pedidos, consulta precios y cambio, asigna repartidores, confirma entregas/pagos, cancela pedidos permitidos y consulta reportes. |
| **Cocinera / Personal de Cocina** | `COCINA` | Visualiza órdenes pendientes y en preparación en el KDS en orden cronológico, lee notas especiales y actualiza estados (`PENDIENTE` → `EN_PREPARACION` → `LISTO`). |
| **Repartidor (Operativo)** | Entidad `repartidor` (operado desde vista `Repartidores` por `ENCARGADO`/`ADMIN`) | Recibe pedidos asignados con dirección, referencias, efectivo a cobrar y cambio a llevar; al finalizar la entrega se confirma entrega y liquidación de pago (`EN_CAMINO` → `ENTREGADO`). |

> **Nota de Diseño sobre el Contrato de BD:** La tabla `usuario` define estrictamente `rol ENUM('ENCARGADO', 'COCINA', 'ADMIN')`. Para respetar el esquema sin alterarlo, los repartidores se gestionan en la tabla `repartidor` y su vista operativa (`Repartidores`) permite filtrar entregas activas por repartidor y confirmar la entrega y pago desde una sesión de `ENCARGADO` o `ADMIN` (p. ej. mostrador o tableta de despacho).

### 2.3 Restricciones de Diseño e Implementación
1. **Inmutabilidad del Esquema SQL:** No se permite renombrar tablas, columnas, tipos `ENUM` ni eliminar restricciones del contrato de base de datos `pedidos_comida`.
2. **Propiedad Exclusiva de Cálculos en BD:**
   - `detalle_pedido.subtotal_linea` y `pedido.total` son columnas `GENERATED ALWAYS AS ... STORED`; el backend nunca debe incluirlas en sentencias `INSERT` ni `UPDATE`.
   - `pedido.subtotal` es mantenido exclusivamente por los triggers `trg_detalle_after_insert`, `trg_detalle_after_update` y `trg_detalle_after_delete`. PHP nunca debe sobrescribir `pedido.subtotal`.
3. **Integridad Referencial (`ON DELETE RESTRICT`):** Ningún cliente, zona con clientes, producto, usuario o repartidor vinculado a pedidos puede eliminarse físicamente; se aplica baja lógica (`activo = 0` o `disponible = 0`).
4. **Sin Dependencias de Pago para Mapas o Mensajería:** Los enlaces a WhatsApp (`https://wa.me/...`) y Google Maps (`https://www.google.com/maps/search/?api=1&query=...`) funcionan sin llaves de API de pago.

---

## 3. Requisitos Específicos

### 3.1 Requisitos de Interfaces Externas

- **UI (Interfaz de Usuario):** Diseño responsive de alto contraste con barra lateral oscura (*slate*), barra superior de KPIs en vivo, etiquetas (*badges*) en forma de píldora por estado y soporte para navegación rápida con teclado en horas pico (`Alt+N` para nuevo pedido).
- **API REST (Interfaz de Software):** Todos los endpoints responden en formato JSON UTF-8 bajo una envolvente uniforme:
  ```json
  {
    "ok": true,
    "data": { },
    "error": null
  }
  ```
  En caso de error, `"ok": false`, `"data": null`, y `"error": { "code": "...", "message": "...", "details": ... }` con el código HTTP semántico apropiado (`400`, `401`, `403`, `404`, `409`, `422`, `500`).
- **Base de Datos:** Conexión PDO MySQL/MariaDB con `charset=utf8mb4`, `PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION` y `PDO::ATTR_EMULATE_PREPARES => false`.

---

### 3.2 Requisitos Funcionales

#### Autenticación y Control de Acceso
- **RF-01 (Autenticación Segura):** El sistema debe autenticar a los usuarios internos mediante `username` y contraseña verificada con `password_verify()` contra `usuario.password_hash`, rechazando usuarios con `activo = 0`.
- **RF-02 (Control de Acceso por Rol - RBAC):** Cada endpoint de la API y cada vista del frontend debe validar el rol autenticado (`ADMIN`, `ENCARGADO`, `COCINA`), devolviendo `403 Forbidden` ante accesos no autorizados.
- **RF-03 (Gestión de Usuarios Internos):** El rol `ADMIN` debe poder listar, crear y activar/desactivar (`activo = 0/1`) cuentas de usuario almacenando contraseñas con `password_hash(..., PASSWORD_DEFAULT)`.

#### Catálogos: Zonas de Envío, Menú y Clientes
- **RF-04 (Gestión de Zonas de Envío):** `ENCARGADO` y `ADMIN` deben poder consultar, crear y actualizar tarifas en `zona_envio` (`costo_envio >= 0`). Si se intenta eliminar una zona con clientes asociados, el sistema debe rechazar la operación con error claro (`409 Conflict`).
- **RF-05 (Gestión del Menú de Productos):** `ENCARGADO` y `ADMIN` deben poder crear productos, actualizar precios (`precio_actual >= 0`) y activar/desactivar disponibilidad (`disponible = 0/1`) sin afectar pedidos históricos.
- **RF-06 (Búsqueda Ultrarrápida de Cliente por WhatsApp):** Al ingresar un teléfono en la toma de pedidos, el sistema debe consultar `GET /api/clientes?telefono=...` y autocompletar nombre, dirección, referencias, zona y `costo_envio`.
- **RF-07 (Alta Rápida y Edición de Clientes):** Si el teléfono no existe, el encargado debe poder registrar al cliente en línea (`nombre`, `telefono` único, `direccion`, `referencias`, `id_zona`) y continuar inmediatamente con el pedido. También debe poder editar datos y consultar el historial de pedidos de cualquier cliente.

#### Toma de Pedidos, Motor de Cálculo y Transacción Atómica
- **RF-08 (Cálculo Automático en Tiempo Real):** Durante la captura de artículos, el sistema debe calcular instantáneamente el subtotal por línea (`cantidad × precio_actual`), el subtotal del pedido, la suma del envío (`subtotal + costo_envio = total`) y, para efectivo, el cambio (`monto_recibido - total`).
- **RF-09 (Registro Transaccional de Pedido y Snapshot de Precios):** Al confirmar un pedido (`POST /api/pedidos`), el backend debe ejecutar una transacción PDO (`beginTransaction` / `commit` / `rollBack`) que:
  1. Valide que el cliente exista, que haya al menos un producto con `cantidad > 0` y `disponible = 1`.
  2. Congele `zona_envio.costo_envio` en `pedido.costo_envio` y `producto.precio_actual` en `detalle_pedido.precio_unitario`.
  3. Inserte el encabezado en `pedido`, las líneas en `detalle_pedido` (permitiendo que los triggers calculen `pedido.subtotal` y la columna generada calcule `pedido.total`) y el registro inicial en `pago`.
  4. Relea el pedido desde la base de datos para retornar exactamente los montos calculados por MySQL/MariaDB.
- **RF-10 (Ticket de Confirmación para WhatsApp):** Tras guardar el pedido, el sistema debe ofrecer un resumen listo para copiar o abrir en WhatsApp (`wa.me`) con número de pedido, artículos, subtotal, envío, total, método de pago y cambio.

#### Despacho Central, Cocina (KDS) y Repartidores
- **RF-11 (Tablero Central de Despacho y KPIs en Vivo):** El tablero principal debe mostrar 5 indicadores en tiempo real (*Pendientes*, *En Preparación*, *Listos / En Camino*, *Entregados Hoy*, *Ventas del Día*), una cola filtrable por estado/búsqueda a la izquierda y un panel de detalle a la derecha con enlace a WhatsApp, enlace a Google Maps, desglose, pago/cambio y botones de acción.
- **RF-12 (Pantalla de Cocina - KDS):** La vista de cocina debe listar los pedidos en estado `PENDIENTE` y `EN_PREPARACION` ordenados cronológicamente (más antiguos primero), resaltando `notas_cocina`, tiempo transcurrido y acciones de un clic (`Iniciar Preparación`, `Marcar Listo`).
- **RF-13 (Control Estricto de Máquina de Estados):** El servidor debe rechazar (`409 Conflict`) cualquier transición de estado ilegal o intento de modificar pedidos en estado terminal (`ENTREGADO` o `CANCELADO`).
- **RF-14 (Gestión y Asignación de Repartidores):** `ENCARGADO` y `ADMIN` deben poder registrar repartidores, alternar su disponibilidad (`disponible`) y asignar un repartidor disponible a un pedido en estado `LISTO`, moviéndolo atómicamente a `EN_CAMINO` (y actualizando la disponibilidad del repartidor cuando corresponda).
- **RF-15 (Confirmación de Entrega y Pago):** Desde el tablero de despacho o la vista de repartidores, se debe poder confirmar la entrega de un pedido `EN_CAMINO`, actualizando su estado a `ENTREGADO`, liquidando `pago` (`estado_pago = 'PAGADO'`, `fecha_pago = NOW()`, validando `monto_recibido` y `cambio`) y liberando al repartidor si no tiene otros pedidos activos.
- **RF-16 (Cancelación de Pedidos y Preservación Histórica):** `ENCARGADO` y `ADMIN` pueden cancelar pedidos únicamente desde `PENDIENTE` o `EN_PREPARACION`. Si el pago asociado figuraba como `PAGADO`, se actualiza a `REEMBOLSADO`. El pedido permanece almacenado permanentemente como registro histórico.

#### Historial y Reportes
- **RF-17 (Reportes de Ventas e Historial):** `ENCARGADO` y `ADMIN` deben poder consultar métricas por fecha o rango de fechas: ventas totales (solo pedidos `ENTREGADO`), ticket promedio, conteo de pedidos por estado, desglose por método de pago, listado histórico de ventas y los productos más vendidos (cantidad e ingresos).
- **RF-18 (Actualización Automática en Tiempo Real):** Las vistas operativas (`Despacho`, `Cocina`, `Repartidores` y la barra de KPIs) deben sincronizarse automáticamente mediante *polling* periódico (cada 10 segundos) y botón de recarga manual sin perder la selección actual.
- **RF-19 (Impresión de Tickets, Comandas y Reportes):** El sistema debe generar vistas previas e impresión optimizada (`@media print`) para Ticket Cliente en formato térmico de 80mm, Comanda de Cocina (sin precios y con notas resaltadas) y Reporte de Ventas en hoja carta/A4.
- **RF-20 (Exportación de Datos a CSV Compatible con Excel):** El sistema debe permitir exportar a archivos `.csv` (UTF-8 con BOM, escape RFC-4180 y protección contra inyección de fórmulas) el historial de ventas y productos más vendidos vía API (`GET /api/reportes/exportar-csv`), así como la cola de despacho, hoja de entregas de repartidores, directorio de clientes, menú y zonas de envío.

---

### 3.3 Máquina de Estados del Pedido (Conforme a UML-4)

| Estado Actual | Estado Destino Permitido | Roles Autorizados | Regla de Negocio en Servidor |
|---|---|---|---|
| *(Inicial)* | `PENDIENTE` | `ENCARGADO`, `ADMIN` | Transacción válida con ≥1 producto disponible y pago registrado. |
| `PENDIENTE` | `EN_PREPARACION` | `COCINA`, `ENCARGADO`, `ADMIN` | Cocina inicia preparación del pedido. |
| `PENDIENTE` | `CANCELADO` | `ENCARGADO`, `ADMIN` | Cancelación antes de cocinar; si `pago.estado_pago = 'PAGADO'` → `'REEMBOLSADO'`. |
| `EN_PREPARACION` | `LISTO` | `COCINA`, `ENCARGADO`, `ADMIN` | Cocina termina y empaca el pedido. |
| `EN_PREPARACION` | `CANCELADO` | `ENCARGADO`, `ADMIN` | Cancelación excepcional; si `pago.estado_pago = 'PAGADO'` → `'REEMBOLSADO'`. |
| `LISTO` | `EN_CAMINO` | `ENCARGADO`, `ADMIN` | Obligatorio asignar un `id_repartidor` válido y disponible. |
| `EN_CAMINO` | `ENTREGADO` | `ENCARGADO`, `ADMIN` | Confirma entrega, marca `pago` como `PAGADO` con `fecha_pago = NOW()` y libera repartidor. |
| `ENTREGADO` | *(Ninguno — Terminal)* | — | Venta cerrada inmutable. Cualquier intento de cambio responde `409 Conflict`. |
| `CANCELADO` | *(Ninguno — Terminal)* | — | Registro histórico inmutable. Cualquier intento de cambio responde `409 Conflict`. |

---

### 3.4 Requisitos de Base de Datos Lógica

1. **Motor y Codificación:** `InnoDB`, `utf8mb4`, `utf8mb4_unicode_ci`.
2. **Entidades Exactas:** `zona_envio`, `cliente`, `usuario`, `repartidor`, `producto`, `pedido`, `detalle_pedido`, `pago`.
3. **Integridad de Montos:**
   - `zona_envio.costo_envio >= 0`, `producto.precio_actual >= 0`, `detalle_pedido.cantidad > 0`, `detalle_pedido.precio_unitario >= 0`, `pago.monto_recibido >= 0`, `pago.cambio >= 0`.
   - `detalle_pedido.subtotal_linea = cantidad * precio_unitario` (`GENERATED ALWAYS AS ... STORED`).
   - `pedido.subtotal = SUM(detalle_pedido.subtotal_linea)` (mantenido por 3 triggers `AFTER INSERT / UPDATE / DELETE`).
   - `pedido.total = subtotal + costo_envio` (`GENERATED ALWAYS AS ... STORED`).
4. **Unicidad:** `zona_envio.nombre_zona`, `cliente.telefono`, `usuario.username`, `repartidor.telefono`.
5. **Índices Operativos:** `idx_pedido_cocina (estado, fecha_hora)`, `idx_pedido_fecha (fecha_hora)`, `idx_producto_menu (disponible, categoria)`, `idx_repartidor_disponible (disponible)`, `idx_detalle_pedido (id_pedido)`, `idx_pago_pedido (id_pedido)`.

---

### 3.5 Requisitos No Funcionales

- **RNF-01 (Seguridad contra Inyección SQL):** El 100% de las consultas SQL deben ejecutarse mediante PDO con sentencias preparadas nativas (`ATTR_EMULATE_PREPARES => false`).
- **RNF-02 (Seguridad de Contraseñas y Sesiones):** Las contraseñas deben almacenarse con `password_hash()` (bcrypt/argon2) y las sesiones API deben autenticarse mediante tokens firmados con HMAC-SHA256 con expiración configurable.
- **RNF-03 (Atomicidad ACID):** La creación de pedidos, la asignación de repartidores y la confirmación de entregas/pagos deben ejecutarse dentro de transacciones PDO con reversión (`rollBack()`) ante cualquier fallo.
- **RNF-04 (Inmutabilidad Financiera Histórica):** Modificar precios de productos o tarifas de zonas nunca debe alterar subtotales ni totales de pedidos ya registrados.
- **RNF-05 (Usabilidad en Horas Pico):** La búsqueda por WhatsApp y la captura de un pedido estándar de 3 artículos debe completarse en menos de 30 segundos, con controles grandes y lectura clara de cambio en efectivo.
- **RNF-06 (Prevención de XSS):** El frontend debe escapar correctamente cualquier texto ingresado por el usuario (`nombre`, `direccion`, `referencias`, `notas_cocina`) antes de renderizarlo en el DOM.
- **RNF-07 (Consistencia de Respuestas API):** Todo endpoint debe devolver el contrato `{ ok, data, error }` con cabeceras `Content-Type: application/json; charset=utf-8` y soporte CORS controlado.
- **RNF-08 (Portabilidad y Cero Compilación):** El frontend funciona directamente con cualquier navegador moderno sin requerir *bundlers* pesados, y el backend funciona en PHP 8+ estándar con `pdo_mysql` sin requerir paquetes externos obligatorios.
- **RNF-09 (Mantenibilidad Modular):** Separación estricta de responsabilidades entre configuración, núcleo HTTP/Auth, servicios de dominio, controladores REST y vistas ES6.
- **RNF-10 (Verificabilidad):** Cada requisito `RF` y `RNF` cuenta con un criterio de prueba explícito en la matriz de trazabilidad.

---

## 4. Matriz de Trazabilidad IEEE-830

| ID | Descripción Resumida | UML | Tablas / Triggers BD | Endpoint(s) API | Vista(s) Frontend | Verificación |
|---|---|---|---|---|---|---|
| **RF-01** | Autenticación segura (`password_verify`) | UML-2 | `usuario` | `POST /api/auth/login`, `GET /api/auth/me` | Pantalla Login | Prueba login válido/inválido/inactivo |
| **RF-02** | Control de acceso RBAC | UML-1, UML-2 | `usuario` | Middleware `Auth::requireRoles()` | Navegación lateral por rol | Prueba `403` de rol `COCINA` en endpoints de `ENCARGADO`/`ADMIN` |
| **RF-03** | Gestión de usuarios y baja lógica | UML-2 | `usuario` | `GET/POST/PATCH /api/usuarios` | Gestión de Usuarios (Admin) | Alta de usuario + desactivación `activo = 0` |
| **RF-04** | Gestión de zonas y tarifas | UML-2, UML-5 | `zona_envio` | `GET/POST/PUT/DELETE /api/zonas` | `Menú y Zonas` | Alta, edición y bloqueo `409` al borrar zona en uso |
| **RF-05** | Gestión de menú y disponibilidad | UML-2, UML-5 | `producto` | `GET/POST/PUT/PATCH /api/productos` | `Menú y Zonas` | Cambio de precio + toggle `disponible = 0` |
| **RF-06** | Búsqueda rápida por teléfono WhatsApp | UML-1, UML-3, UML-6 | `cliente`, `zona_envio` | `GET /api/clientes?telefono=...` | `Nuevo Pedido Rápido` | Autocompletado de dirección y `costo_envio` |
| **RF-07** | Alta rápida y edición de clientes | UML-1, UML-3, UML-6 | `cliente` | `POST /api/clientes`, `GET/PUT /api/clientes/{id}` | `Nuevo Pedido Rápido`, `Clientes` | Registro en línea + historial de pedidos |
| **RF-08** | Cálculo en vivo de total y cambio | UML-1, UML-5, UML-6 | — (preview) + BD | `CalculationService` + `POST /api/pedidos` | `Nuevo Pedido Rápido` | Verificación `subtotal + envío = total` y `cambio` |
| **RF-09** | Creación transaccional + snapshot + triggers | UML-3, UML-6 | `pedido`, `detalle_pedido`, `pago`, 3 triggers | `POST /api/pedidos` | `Nuevo Pedido Rápido` | Verificación ACID, triggers y snapshot tras cambiar precio |
| **RF-10** | Resumen / ticket para WhatsApp | UML-6 | `pedido`, `detalle_pedido` | `POST /api/pedidos`, `GET /api/pedidos/{id}` | Modal confirmación + `Despacho` | Generación de texto y enlace `wa.me` |
| **RF-11** | Tablero central Shipday y KPIs | UML-5 | `pedido`, `cliente`, `repartidor`, `pago` | `GET /api/kpis`, `GET /api/pedidos`, `GET /api/pedidos/{id}` | `Despacho` + Barra KPI | Validación de conteos, filtros, enlaces Maps/WhatsApp |
| **RF-12** | Pantalla de Cocina (KDS) | UML-1, UML-3, UML-5 | `pedido`, `detalle_pedido` | `GET /api/pedidos?vista=cocina`, `PATCH /api/pedidos/{id}/estado` | `Cocina (KDS)` | Orden cronológico, notas resaltadas, 1 clic |
| **RF-13** | Guardia de máquina de estados | UML-4 | `pedido` | `PATCH /api/pedidos/{id}/estado`, `/asignar-repartidor`, `/entregar` | Todas las vistas operativas | Rechazo `409` en salto `PENDIENTE→ENTREGADO` y edición de `ENTREGADO`/`CANCELADO` |
| **RF-14** | Gestión y asignación de repartidores | UML-1, UML-3, UML-4 | `repartidor`, `pedido` | `GET/POST/PUT/PATCH /api/repartidores`, `PATCH /api/pedidos/{id}/asignar-repartidor` | `Despacho`, `Repartidores` | Filtro `disponible=1`, transición `LISTO→EN_CAMINO` |
| **RF-15** | Confirmación de entrega y pago | UML-1, UML-3, UML-4 | `pedido`, `pago`, `repartidor` | `PATCH /api/pedidos/{id}/entregar` | `Repartidores`, `Despacho` | Transición `EN_CAMINO→ENTREGADO`, `estado_pago='PAGADO'`, `fecha_pago` |
| **RF-16** | Cancelación y registro histórico | UML-1, UML-4 | `pedido`, `pago` | `PATCH /api/pedidos/{id}/estado` | `Despacho` | Cancelación desde `PENDIENTE`/`EN_PREPARACION` + reembolso si estaba pagado |
| **RF-17** | Reportes de ventas y top productos | UML-1, UML-5 | `pedido`, `detalle_pedido`, `producto`, `pago` | `GET /api/reportes/resumen` | `Reportes` | Totales por rango de fechas, estados y top productos |
| **RF-18** | Actualización periódica en vivo | UML-5 | `pedido` | `GET /api/kpis`, `GET /api/pedidos` | `app.js` (polling 10s) | Refresco automático sin pérdida de estado |
| **RF-19** | Impresión de tickets 80mm, comandas y reportes | UML-5, UML-6 | `pedido`, `detalle_pedido`, `pago` | `GET /api/pedidos/{id}`, `GET /api/reportes/resumen` | `Despacho`, `Nuevo Pedido`, `Cocina`, `Repartidores`, `Reportes` | Vista previa 80mm/comanda y estilos `@media print` |
| **RF-20** | Exportación CSV UTF-8 BOM (Excel) | UML-5 | `pedido`, `detalle_pedido`, `cliente`, `producto`, `zona_envio` | `GET /api/reportes/exportar-csv` | `Reportes`, `Despacho`, `Repartidores`, `Clientes`, `Menú y Zonas` | Validación de BOM, columnas CSV y RBAC `403` |
| **RNF-01..10** | Seguridad, ACID, integridad, XSS, portabilidad | UML-5 | Todas + `ON DELETE RESTRICT` | Toda la API | Todo el frontend | Pruebas reales en MariaDB, PHP API y navegador |
