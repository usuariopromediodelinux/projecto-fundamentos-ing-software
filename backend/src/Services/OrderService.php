<?php

declare(strict_types=1);

namespace App\Services;

use App\Config\Database;
use App\Core\ApiException;
use PDO;
use Throwable;

/**
 * Servicio central de Pedidos: creación transaccional, snapshots, despacho, KDS y entregas.
 *
 * Reglas críticas de BD respetadas:
 *  - Nunca se escribe detalle_pedido.subtotal_linea ni pedido.total (GENERATED STORED).
 *  - Nunca se escribe pedido.subtotal manualmente (propiedad exclusiva de los triggers).
 *  - Se congela producto.precio_actual y zona_envio.costo_envio al crear el pedido.
 */
final class OrderService
{
    private PDO $pdo;

    public function __construct()
    {
        $this->pdo = Database::getConnection();
    }

    /**
     * Obtiene los KPIs en tiempo real para la barra superior estilo Shipday.
     *
     * @return array<string, mixed>
     */
    public function getKpis(): array
    {
        $stmt = $this->pdo->query(
            "SELECT
                SUM(CASE WHEN estado = 'PENDIENTE' THEN 1 ELSE 0 END) AS pendientes,
                SUM(CASE WHEN estado = 'EN_PREPARACION' THEN 1 ELSE 0 END) AS en_preparacion,
                SUM(CASE WHEN estado IN ('LISTO', 'EN_CAMINO') THEN 1 ELSE 0 END) AS listos_en_camino,
                SUM(CASE WHEN estado = 'LISTO' THEN 1 ELSE 0 END) AS listos,
                SUM(CASE WHEN estado = 'EN_CAMINO' THEN 1 ELSE 0 END) AS en_camino,
                SUM(CASE WHEN estado = 'ENTREGADO' AND DATE(fecha_hora) = CURDATE() THEN 1 ELSE 0 END) AS entregados_hoy,
                COALESCE(SUM(CASE WHEN estado = 'ENTREGADO' AND DATE(fecha_hora) = CURDATE() THEN total ELSE 0.00 END), 0.00) AS ventas_hoy
             FROM pedido"
        );
        $row = $stmt->fetch() ?: [];

        $availStmt = $this->pdo->query('SELECT COUNT(*) AS disponibles FROM repartidor WHERE disponible = 1');
        $availRow = $availStmt->fetch() ?: [];

        return [
            'pendientes' => (int) ($row['pendientes'] ?? 0),
            'en_preparacion' => (int) ($row['en_preparacion'] ?? 0),
            'listos_en_camino' => (int) ($row['listos_en_camino'] ?? 0),
            'listos' => (int) ($row['listos'] ?? 0),
            'en_camino' => (int) ($row['en_camino'] ?? 0),
            'entregados_hoy' => (int) ($row['entregados_hoy'] ?? 0),
            'ventas_hoy' => CalculationService::formatMoney($row['ventas_hoy'] ?? 0),
            'repartidores_disponibles' => (int) ($availRow['disponibles'] ?? 0),
        ];
    }

    /**
     * Lista pedidos filtrados por vista (despacho, cocina, entregas), estado, búsqueda, fecha o repartidor.
     *
     * @param array<string, mixed> $filters
     * @return array<int, array<string, mixed>>
     */
    public function listOrders(array $filters = []): array
    {
        $where = [];
        $params = [];

        $vista = isset($filters['vista']) ? strtolower(trim((string) $filters['vista'])) : '';
        if ($vista === 'cocina') {
            $where[] = "p.estado IN ('PENDIENTE', 'EN_PREPARACION')";
        } elseif ($vista === 'entregas') {
            $where[] = "p.estado IN ('LISTO', 'EN_CAMINO')";
        } elseif ($vista === 'activos') {
            $where[] = "p.estado IN ('PENDIENTE', 'EN_PREPARACION', 'LISTO', 'EN_CAMINO')";
        }

        if (!empty($filters['estado'])) {
            $estados = array_filter(array_map('trim', explode(',', strtoupper((string) $filters['estado']))));
            $valid = array_values(array_intersect($estados, OrderStateMachine::VALID_STATES));
            if ($valid !== []) {
                $placeholders = [];
                foreach ($valid as $idx => $st) {
                    $ph = ":estado_{$idx}";
                    $placeholders[] = $ph;
                    $params[$ph] = $st;
                }
                $where[] = 'p.estado IN (' . implode(', ', $placeholders) . ')';
            }
        }

        if (!empty($filters['id_repartidor']) && ctype_digit((string) $filters['id_repartidor'])) {
            $where[] = 'p.id_repartidor = :id_repartidor';
            $params[':id_repartidor'] = (int) $filters['id_repartidor'];
        }

        if (!empty($filters['id_cliente']) && ctype_digit((string) $filters['id_cliente'])) {
            $where[] = 'p.id_cliente = :id_cliente';
            $params[':id_cliente'] = (int) $filters['id_cliente'];
        }

        if (!empty($filters['fecha'])) {
            $where[] = 'DATE(p.fecha_hora) = :fecha';
            $params[':fecha'] = (string) $filters['fecha'];
        }

        if (!empty($filters['q'])) {
            $q = trim((string) $filters['q']);
            $where[] = '(CAST(p.id_pedido AS CHAR) LIKE :q1 OR c.nombre LIKE :q2 OR c.telefono LIKE :q3 OR c.direccion LIKE :q4)';
            $like = "%{$q}%";
            $params[':q1'] = $like;
            $params[':q2'] = $like;
            $params[':q3'] = $like;
            $params[':q4'] = $like;
        }

        $whereSql = $where === [] ? '' : 'WHERE ' . implode(' AND ', $where);

        // KDS ordena cronológicamente (más antiguo primero); despacho prioriza activos recientes
        $orderBy = $vista === 'cocina'
            ? 'ORDER BY p.fecha_hora ASC, p.id_pedido ASC'
            : "ORDER BY FIELD(p.estado, 'PENDIENTE', 'EN_PREPARACION', 'LISTO', 'EN_CAMINO', 'ENTREGADO', 'CANCELADO'), p.fecha_hora DESC";

        $limit = isset($filters['limit']) && ctype_digit((string) $filters['limit'])
            ? min(200, max(1, (int) $filters['limit']))
            : 100;

        $sql = "SELECT
                    p.id_pedido,
                    p.id_cliente,
                    p.id_usuario,
                    p.id_repartidor,
                    p.fecha_hora,
                    p.estado,
                    p.subtotal,
                    p.costo_envio,
                    p.total,
                    p.notas_cocina,
                    c.nombre AS cliente_nombre,
                    c.telefono AS cliente_telefono,
                    c.direccion AS cliente_direccion,
                    c.referencias AS cliente_referencias,
                    z.id_zona AS zona_id,
                    z.nombre_zona AS zona_nombre,
                    u.nombre AS usuario_nombre,
                    r.nombre AS repartidor_nombre,
                    r.telefono AS repartidor_telefono,
                    r.vehiculo AS repartidor_vehiculo,
                    pg.id_pago,
                    pg.metodo_pago,
                    pg.monto_recibido,
                    pg.cambio,
                    pg.estado_pago,
                    pg.fecha_pago
                FROM pedido p
                INNER JOIN cliente c ON c.id_cliente = p.id_cliente
                INNER JOIN zona_envio z ON z.id_zona = c.id_zona
                INNER JOIN usuario u ON u.id_usuario = p.id_usuario
                LEFT JOIN repartidor r ON r.id_repartidor = p.id_repartidor
                LEFT JOIN pago pg ON pg.id_pago = (
                    SELECT MAX(pg2.id_pago) FROM pago pg2 WHERE pg2.id_pedido = p.id_pedido
                )
                {$whereSql}
                {$orderBy}
                LIMIT {$limit}";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        if ($rows === []) {
            return [];
        }

        // Cargar detalles en lote (evita N+1 queries)
        $orderIds = array_map(static fn (array $r): int => (int) $r['id_pedido'], $rows);
        $inPlaceholders = implode(',', array_fill(0, count($orderIds), '?'));
        $detailStmt = $this->pdo->prepare(
            "SELECT
                d.id_detalle,
                d.id_pedido,
                d.id_producto,
                pr.nombre AS producto_nombre,
                pr.categoria AS producto_categoria,
                d.cantidad,
                d.precio_unitario,
                d.subtotal_linea
             FROM detalle_pedido d
             INNER JOIN producto pr ON pr.id_producto = d.id_producto
             WHERE d.id_pedido IN ({$inPlaceholders})
             ORDER BY d.id_detalle ASC"
        );
        $detailStmt->execute($orderIds);
        $detailsByOrder = [];
        foreach ($detailStmt->fetchAll() as $d) {
            $oid = (int) $d['id_pedido'];
            $detailsByOrder[$oid][] = [
                'id_detalle' => (int) $d['id_detalle'],
                'id_producto' => (int) $d['id_producto'],
                'nombre' => (string) $d['producto_nombre'],
                'categoria' => (string) $d['producto_categoria'],
                'cantidad' => (int) $d['cantidad'],
                'precio_unitario' => CalculationService::formatMoney($d['precio_unitario']),
                'subtotal_linea' => CalculationService::formatMoney($d['subtotal_linea']),
            ];
        }

        return array_map(
            fn (array $row): array => $this->hydrateOrderRow($row, $detailsByOrder[(int) $row['id_pedido']] ?? []),
            $rows
        );
    }

    /**
     * Obtiene un pedido completo con cliente, zona, detalles, repartidor y pago.
     *
     * @return array<string, mixed>
     */
    public function getOrderById(int $idPedido): array
    {
        $stmt = $this->pdo->prepare(
            "SELECT
                p.id_pedido,
                p.id_cliente,
                p.id_usuario,
                p.id_repartidor,
                p.fecha_hora,
                p.estado,
                p.subtotal,
                p.costo_envio,
                p.total,
                p.notas_cocina,
                c.nombre AS cliente_nombre,
                c.telefono AS cliente_telefono,
                c.direccion AS cliente_direccion,
                c.referencias AS cliente_referencias,
                z.id_zona AS zona_id,
                z.nombre_zona AS zona_nombre,
                u.nombre AS usuario_nombre,
                r.nombre AS repartidor_nombre,
                r.telefono AS repartidor_telefono,
                r.vehiculo AS repartidor_vehiculo,
                pg.id_pago,
                pg.metodo_pago,
                pg.monto_recibido,
                pg.cambio,
                pg.estado_pago,
                pg.fecha_pago
             FROM pedido p
             INNER JOIN cliente c ON c.id_cliente = p.id_cliente
             INNER JOIN zona_envio z ON z.id_zona = c.id_zona
             INNER JOIN usuario u ON u.id_usuario = p.id_usuario
             LEFT JOIN repartidor r ON r.id_repartidor = p.id_repartidor
             LEFT JOIN pago pg ON pg.id_pago = (
                 SELECT MAX(pg2.id_pago) FROM pago pg2 WHERE pg2.id_pedido = p.id_pedido
             )
             WHERE p.id_pedido = :id
             LIMIT 1"
        );
        $stmt->execute([':id' => $idPedido]);
        $row = $stmt->fetch();

        if (!$row) {
            throw new ApiException(404, 'ORDER_NOT_FOUND', "No existe el pedido #{$idPedido}.");
        }

        $detailStmt = $this->pdo->prepare(
            'SELECT
                d.id_detalle,
                d.id_producto,
                pr.nombre AS producto_nombre,
                pr.categoria AS producto_categoria,
                d.cantidad,
                d.precio_unitario,
                d.subtotal_linea
             FROM detalle_pedido d
             INNER JOIN producto pr ON pr.id_producto = d.id_producto
             WHERE d.id_pedido = :id
             ORDER BY d.id_detalle ASC'
        );
        $detailStmt->execute([':id' => $idPedido]);
        $items = array_map(static fn (array $d): array => [
            'id_detalle' => (int) $d['id_detalle'],
            'id_producto' => (int) $d['id_producto'],
            'nombre' => (string) $d['producto_nombre'],
            'categoria' => (string) $d['producto_categoria'],
            'cantidad' => (int) $d['cantidad'],
            'precio_unitario' => CalculationService::formatMoney($d['precio_unitario']),
            'subtotal_linea' => CalculationService::formatMoney($d['subtotal_linea']),
        ], $detailStmt->fetchAll());

        return $this->hydrateOrderRow($row, $items);
    }

    /**
     * Crea un pedido completo dentro de una transacción PDO ACID.
     *
     * @param array<string, mixed> $payload
     * @return array<string, mixed>
     */
    public function createOrder(array $payload, int $idUsuario): array
    {
        $idCliente = isset($payload['id_cliente']) && is_numeric($payload['id_cliente'])
            ? (int) $payload['id_cliente']
            : 0;
        if ($idCliente <= 0) {
            throw new ApiException(422, 'INVALID_CLIENT', 'Debes seleccionar un cliente válido.');
        }

        $rawItems = $payload['items'] ?? null;
        if (!is_array($rawItems) || $rawItems === []) {
            throw new ApiException(422, 'EMPTY_ITEMS', 'El pedido debe contener al menos un producto.');
        }

        // Agrupar cantidades si se repite el mismo id_producto
        $groupedItems = [];
        foreach ($rawItems as $item) {
            if (!is_array($item)) {
                throw new ApiException(422, 'INVALID_ITEM', 'Formato de línea de producto inválido.');
            }
            $idProd = isset($item['id_producto']) && is_numeric($item['id_producto']) ? (int) $item['id_producto'] : 0;
            $qty = isset($item['cantidad']) && is_numeric($item['cantidad']) ? (int) $item['cantidad'] : 0;
            if ($idProd <= 0 || $qty <= 0) {
                throw new ApiException(422, 'INVALID_ITEM', 'Cada producto debe tener id_producto válido y cantidad > 0.');
            }
            $groupedItems[$idProd] = ($groupedItems[$idProd] ?? 0) + $qty;
        }

        $notasCocina = isset($payload['notas_cocina']) ? trim((string) $payload['notas_cocina']) : null;
        if ($notasCocina === '') {
            $notasCocina = null;
        }

        $pagoInput = is_array($payload['pago'] ?? null) ? $payload['pago'] : [];
        $metodoPago = (string) ($pagoInput['metodo_pago'] ?? $payload['metodo_pago'] ?? 'EFECTIVO');
        $montoRecibidoRaw = $pagoInput['monto_recibido'] ?? $payload['monto_recibido'] ?? 0;
        $estadoPagoRaw = isset($pagoInput['estado_pago'])
            ? (string) $pagoInput['estado_pago']
            : (isset($payload['estado_pago']) ? (string) $payload['estado_pago'] : null);

        $this->pdo->beginTransaction();

        try {
            // 1. Obtener cliente y congelar tarifa de envío de su zona
            $clientStmt = $this->pdo->prepare(
                'SELECT c.id_cliente, z.costo_envio
                 FROM cliente c
                 INNER JOIN zona_envio z ON z.id_zona = c.id_zona
                 WHERE c.id_cliente = :id
                 LIMIT 1'
            );
            $clientStmt->execute([':id' => $idCliente]);
            $clientRow = $clientStmt->fetch();
            if (!$clientRow) {
                throw new ApiException(404, 'CLIENT_NOT_FOUND', 'El cliente especificado no existe.');
            }
            $costoEnvioSnapshot = CalculationService::formatMoney($clientRow['costo_envio']);

            // 2. Obtener productos y congelar precio_actual verificando disponible = 1
            $prodIds = array_keys($groupedItems);
            $inPh = implode(',', array_fill(0, count($prodIds), '?'));
            $prodStmt = $this->pdo->prepare(
                "SELECT id_producto, nombre, precio_actual, disponible
                 FROM producto
                 WHERE id_producto IN ({$inPh})"
            );
            $prodStmt->execute($prodIds);
            $productsById = [];
            foreach ($prodStmt->fetchAll() as $p) {
                $productsById[(int) $p['id_producto']] = $p;
            }

            foreach ($groupedItems as $idProd => $qty) {
                if (!isset($productsById[$idProd])) {
                    throw new ApiException(422, 'PRODUCT_NOT_FOUND', "El producto #{$idProd} no existe.");
                }
                if (!(bool) $productsById[$idProd]['disponible']) {
                    throw new ApiException(
                        422,
                        'PRODUCT_UNAVAILABLE',
                        sprintf("El producto '%s' no está disponible actualmente.", $productsById[$idProd]['nombre'])
                    );
                }
            }

            // 3. Insertar encabezado pedido (sin subtotal ni total: triggers y columna generada)
            $orderStmt = $this->pdo->prepare(
                'INSERT INTO pedido (id_cliente, id_usuario, id_repartidor, estado, costo_envio, notas_cocina)
                 VALUES (:id_cliente, :id_usuario, NULL, :estado, :costo_envio, :notas_cocina)'
            );
            $orderStmt->execute([
                ':id_cliente' => $idCliente,
                ':id_usuario' => $idUsuario,
                ':estado' => 'PENDIENTE',
                ':costo_envio' => $costoEnvioSnapshot,
                ':notas_cocina' => $notasCocina,
            ]);
            $idPedido = (int) $this->pdo->lastInsertId();

            // 4. Insertar detalle_pedido (sin subtotal_linea: columna generada + triggers actualizan pedido.subtotal)
            $detailStmt = $this->pdo->prepare(
                'INSERT INTO detalle_pedido (id_pedido, id_producto, cantidad, precio_unitario)
                 VALUES (:id_pedido, :id_producto, :cantidad, :precio_unitario)'
            );
            foreach ($groupedItems as $idProd => $qty) {
                $detailStmt->execute([
                    ':id_pedido' => $idPedido,
                    ':id_producto' => $idProd,
                    ':cantidad' => $qty,
                    ':precio_unitario' => CalculationService::formatMoney($productsById[$idProd]['precio_actual']),
                ]);
            }

            // 5. Releer subtotal y total exactamente como los calculó MySQL/MariaDB
            $totalsStmt = $this->pdo->prepare(
                'SELECT subtotal, costo_envio, total FROM pedido WHERE id_pedido = :id LIMIT 1'
            );
            $totalsStmt->execute([':id' => $idPedido]);
            $totalsRow = $totalsStmt->fetch();
            if (!$totalsRow) {
                throw new ApiException(500, 'ORDER_READBACK_ERROR', 'No se pudo releer el total del pedido.');
            }
            $exactTotal = CalculationService::formatMoney($totalsRow['total']);

            // 6. Validar e insertar pago inicial
            $payment = CalculationService::prepareInitialPayment(
                $metodoPago,
                $montoRecibidoRaw,
                $estadoPagoRaw,
                $exactTotal
            );

            $payStmt = $this->pdo->prepare(
                'INSERT INTO pago (id_pedido, metodo_pago, monto_recibido, cambio, estado_pago, fecha_pago)
                 VALUES (:id_pedido, :metodo_pago, :monto_recibido, :cambio, :estado_pago, :fecha_pago)'
            );
            $payStmt->execute([
                ':id_pedido' => $idPedido,
                ':metodo_pago' => $payment['metodo_pago'],
                ':monto_recibido' => $payment['monto_recibido'],
                ':cambio' => $payment['cambio'],
                ':estado_pago' => $payment['estado_pago'],
                ':fecha_pago' => $payment['fecha_pago'],
            ]);

            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        return $this->getOrderById($idPedido);
    }

    /**
     * Cambia estado de pedido validando la máquina de estados (EN_PREPARACION, LISTO, CANCELADO).
     *
     * @return array<string, mixed>
     */
    public function changeStatus(int $idPedido, string $targetStatus, string $userRole): array
    {
        $target = strtoupper(trim($targetStatus));

        // EN_CAMINO y ENTREGADO requieren invariantes adicionales (repartidor / liquidación de pago)
        if ($target === 'EN_CAMINO') {
            throw new ApiException(
                422,
                'USE_ASSIGN_DRIVER_ENDPOINT',
                'Para pasar un pedido a EN_CAMINO debes asignar un repartidor mediante /asignar-repartidor.'
            );
        }
        if ($target === 'ENTREGADO') {
            throw new ApiException(
                422,
                'USE_DELIVER_ENDPOINT',
                'Para pasar un pedido a ENTREGADO debes confirmar entrega y pago mediante /entregar.'
            );
        }

        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare('SELECT id_pedido, estado FROM pedido WHERE id_pedido = :id FOR UPDATE');
            $stmt->execute([':id' => $idPedido]);
            $order = $stmt->fetch();
            if (!$order) {
                throw new ApiException(404, 'ORDER_NOT_FOUND', "No existe el pedido #{$idPedido}.");
            }

            OrderStateMachine::assertTransition((string) $order['estado'], $target, $userRole);

            $upd = $this->pdo->prepare('UPDATE pedido SET estado = :estado WHERE id_pedido = :id');
            $upd->execute([':estado' => $target, ':id' => $idPedido]);

            // Si se cancela un pedido ya pagado, se registra como REEMBOLSADO
            if ($target === 'CANCELADO') {
                $refundStmt = $this->pdo->prepare(
                    "UPDATE pago
                     SET estado_pago = 'REEMBOLSADO'
                     WHERE id_pedido = :id AND estado_pago = 'PAGADO'"
                );
                $refundStmt->execute([':id' => $idPedido]);
            }

            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        return $this->getOrderById($idPedido);
    }

    /**
     * Asigna un repartidor disponible a un pedido LISTO y lo transiciona a EN_CAMINO.
     *
     * @return array<string, mixed>
     */
    public function assignDriver(int $idPedido, int $idRepartidor, string $userRole, bool $markUnavailable = true): array
    {
        if ($idRepartidor <= 0) {
            throw new ApiException(422, 'INVALID_DRIVER', 'Debes seleccionar un repartidor válido.');
        }

        $this->pdo->beginTransaction();
        try {
            $orderStmt = $this->pdo->prepare(
                'SELECT id_pedido, estado, id_repartidor FROM pedido WHERE id_pedido = :id FOR UPDATE'
            );
            $orderStmt->execute([':id' => $idPedido]);
            $order = $orderStmt->fetch();
            if (!$order) {
                throw new ApiException(404, 'ORDER_NOT_FOUND', "No existe el pedido #{$idPedido}.");
            }

            OrderStateMachine::assertTransition((string) $order['estado'], 'EN_CAMINO', $userRole);

            $drvStmt = $this->pdo->prepare(
                'SELECT id_repartidor, nombre, disponible FROM repartidor WHERE id_repartidor = :id FOR UPDATE'
            );
            $drvStmt->execute([':id' => $idRepartidor]);
            $driver = $drvStmt->fetch();
            if (!$driver) {
                throw new ApiException(404, 'DRIVER_NOT_FOUND', 'El repartidor seleccionado no existe.');
            }
            if (!(bool) $driver['disponible']) {
                throw new ApiException(
                    409,
                    'DRIVER_UNAVAILABLE',
                    sprintf("El repartidor '%s' no está disponible en este momento.", $driver['nombre'])
                );
            }

            $updOrder = $this->pdo->prepare(
                "UPDATE pedido
                 SET id_repartidor = :id_repartidor, estado = 'EN_CAMINO'
                 WHERE id_pedido = :id_pedido"
            );
            $updOrder->execute([
                ':id_repartidor' => $idRepartidor,
                ':id_pedido' => $idPedido,
            ]);

            if ($markUnavailable) {
                $updDrv = $this->pdo->prepare('UPDATE repartidor SET disponible = 0 WHERE id_repartidor = :id');
                $updDrv->execute([':id' => $idRepartidor]);
            }

            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        return $this->getOrderById($idPedido);
    }

    /**
     * Confirma entrega y liquidación de pago (EN_CAMINO -> ENTREGADO) y libera al repartidor.
     *
     * @param array<string, mixed> $payload
     * @return array<string, mixed>
     */
    public function confirmDelivery(int $idPedido, array $payload, string $userRole): array
    {
        $this->pdo->beginTransaction();
        try {
            $orderStmt = $this->pdo->prepare(
                'SELECT id_pedido, estado, total, id_repartidor FROM pedido WHERE id_pedido = :id FOR UPDATE'
            );
            $orderStmt->execute([':id' => $idPedido]);
            $order = $orderStmt->fetch();
            if (!$order) {
                throw new ApiException(404, 'ORDER_NOT_FOUND', "No existe el pedido #{$idPedido}.");
            }

            OrderStateMachine::assertTransition((string) $order['estado'], 'ENTREGADO', $userRole);

            $payStmt = $this->pdo->prepare(
                'SELECT id_pago, metodo_pago, monto_recibido, cambio, estado_pago, fecha_pago
                 FROM pago
                 WHERE id_pedido = :id
                 ORDER BY id_pago DESC
                 LIMIT 1
                 FOR UPDATE'
            );
            $payStmt->execute([':id' => $idPedido]);
            $existingPay = $payStmt->fetch();

            $metodo = (string) ($payload['metodo_pago'] ?? ($existingPay['metodo_pago'] ?? 'EFECTIVO'));
            $montoRecibido = array_key_exists('monto_recibido', $payload)
                ? $payload['monto_recibido']
                : ($existingPay['monto_recibido'] ?? $order['total']);

            $settled = CalculationService::prepareDeliverySettlement(
                $metodo,
                $montoRecibido,
                CalculationService::formatMoney($order['total']),
                $existingPay ? ($existingPay['fecha_pago'] ?? null) : null
            );

            if ($existingPay) {
                $updPay = $this->pdo->prepare(
                    'UPDATE pago
                     SET metodo_pago = :metodo_pago,
                         monto_recibido = :monto_recibido,
                         cambio = :cambio,
                         estado_pago = :estado_pago,
                         fecha_pago = :fecha_pago
                     WHERE id_pago = :id_pago'
                );
                $updPay->execute([
                    ':metodo_pago' => $settled['metodo_pago'],
                    ':monto_recibido' => $settled['monto_recibido'],
                    ':cambio' => $settled['cambio'],
                    ':estado_pago' => $settled['estado_pago'],
                    ':fecha_pago' => $settled['fecha_pago'],
                    ':id_pago' => (int) $existingPay['id_pago'],
                ]);
            } else {
                $insPay = $this->pdo->prepare(
                    'INSERT INTO pago (id_pedido, metodo_pago, monto_recibido, cambio, estado_pago, fecha_pago)
                     VALUES (:id_pedido, :metodo_pago, :monto_recibido, :cambio, :estado_pago, :fecha_pago)'
                );
                $insPay->execute([
                    ':id_pedido' => $idPedido,
                    ':metodo_pago' => $settled['metodo_pago'],
                    ':monto_recibido' => $settled['monto_recibido'],
                    ':cambio' => $settled['cambio'],
                    ':estado_pago' => $settled['estado_pago'],
                    ':fecha_pago' => $settled['fecha_pago'],
                ]);
            }

            $updOrder = $this->pdo->prepare("UPDATE pedido SET estado = 'ENTREGADO' WHERE id_pedido = :id");
            $updOrder->execute([':id' => $idPedido]);

            // Liberar al repartidor si ya no tiene otros pedidos EN_CAMINO
            if ($order['id_repartidor'] !== null) {
                $idRep = (int) $order['id_repartidor'];
                $activeStmt = $this->pdo->prepare(
                    "SELECT COUNT(*) AS activos
                     FROM pedido
                     WHERE id_repartidor = :id_rep AND estado = 'EN_CAMINO'"
                );
                $activeStmt->execute([':id_rep' => $idRep]);
                $activeCount = (int) ($activeStmt->fetch()['activos'] ?? 0);
                if ($activeCount === 0) {
                    $freeDrv = $this->pdo->prepare('UPDATE repartidor SET disponible = 1 WHERE id_repartidor = :id');
                    $freeDrv->execute([':id' => $idRep]);
                }
            }

            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        return $this->getOrderById($idPedido);
    }

    /**
     * @param array<string, mixed> $row
     * @param array<int, array<string, mixed>> $items
     * @return array<string, mixed>
     */
    private function hydrateOrderRow(array $row, array $items): array
    {
        return [
            'id_pedido' => (int) $row['id_pedido'],
            'fecha_hora' => (string) $row['fecha_hora'],
            'estado' => (string) $row['estado'],
            'subtotal' => CalculationService::formatMoney($row['subtotal']),
            'costo_envio' => CalculationService::formatMoney($row['costo_envio']),
            'total' => CalculationService::formatMoney($row['total']),
            'notas_cocina' => $row['notas_cocina'] !== null ? (string) $row['notas_cocina'] : null,
            'usuario' => [
                'id_usuario' => (int) $row['id_usuario'],
                'nombre' => (string) $row['usuario_nombre'],
            ],
            'cliente' => [
                'id_cliente' => (int) $row['id_cliente'],
                'nombre' => (string) $row['cliente_nombre'],
                'telefono' => (string) $row['cliente_telefono'],
                'direccion' => (string) $row['cliente_direccion'],
                'referencias' => $row['cliente_referencias'] !== null ? (string) $row['cliente_referencias'] : null,
                'id_zona' => (int) $row['zona_id'],
                'nombre_zona' => (string) $row['zona_nombre'],
            ],
            'repartidor' => $row['id_repartidor'] !== null ? [
                'id_repartidor' => (int) $row['id_repartidor'],
                'nombre' => (string) $row['repartidor_nombre'],
                'telefono' => (string) $row['repartidor_telefono'],
                'vehiculo' => $row['repartidor_vehiculo'] !== null ? (string) $row['repartidor_vehiculo'] : null,
            ] : null,
            'pago' => $row['id_pago'] !== null ? [
                'id_pago' => (int) $row['id_pago'],
                'metodo_pago' => (string) $row['metodo_pago'],
                'monto_recibido' => CalculationService::formatMoney($row['monto_recibido']),
                'cambio' => CalculationService::formatMoney($row['cambio']),
                'estado_pago' => (string) $row['estado_pago'],
                'fecha_pago' => $row['fecha_pago'] !== null ? (string) $row['fecha_pago'] : null,
            ] : null,
            'items' => $items,
        ];
    }
}
