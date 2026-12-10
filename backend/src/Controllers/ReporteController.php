<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Config\Database;
use App\Core\ApiException;
use App\Core\Auth;
use App\Core\Request;
use App\Core\Response;
use App\Services\CalculationService;

final class ReporteController
{
    private static function validateDate(string $value, string $fieldName): string
    {
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) !== 1) {
            throw new ApiException(422, 'INVALID_DATE', "El parámetro '{$fieldName}' debe tener formato YYYY-MM-DD.");
        }
        return $value;
    }

    public function resumen(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);

        $today = date('Y-m-d');
        $desde = isset($request->query['desde']) && trim((string) $request->query['desde']) !== ''
            ? self::validateDate(trim((string) $request->query['desde']), 'desde')
            : $today;
        $hasta = isset($request->query['hasta']) && trim((string) $request->query['hasta']) !== ''
            ? self::validateDate(trim((string) $request->query['hasta']), 'hasta')
            : $today;

        if ($desde > $hasta) {
            throw new ApiException(422, 'INVALID_DATE_RANGE', 'La fecha "desde" no puede ser mayor que la fecha "hasta".');
        }

        $desdeDt = "{$desde} 00:00:00";
        $hastaDt = "{$hasta} 23:59:59";
        $pdo = Database::getConnection();

        // 1. Resumen global del periodo
        $summaryStmt = $pdo->prepare(
            "SELECT
                COUNT(*) AS total_pedidos,
                SUM(CASE WHEN estado = 'ENTREGADO' THEN 1 ELSE 0 END) AS pedidos_entregados,
                SUM(CASE WHEN estado = 'CANCELADO' THEN 1 ELSE 0 END) AS pedidos_cancelados,
                COALESCE(SUM(CASE WHEN estado = 'ENTREGADO' THEN total ELSE 0.00 END), 0.00) AS ventas_totales,
                COALESCE(SUM(CASE WHEN estado = 'ENTREGADO' THEN subtotal ELSE 0.00 END), 0.00) AS ventas_comida,
                COALESCE(SUM(CASE WHEN estado = 'ENTREGADO' THEN costo_envio ELSE 0.00 END), 0.00) AS total_envios
             FROM pedido
             WHERE fecha_hora BETWEEN :desde AND :hasta"
        );
        $summaryStmt->execute([':desde' => $desdeDt, ':hasta' => $hastaDt]);
        $sumRow = $summaryStmt->fetch() ?: [];

        $entregados = (int) ($sumRow['pedidos_entregados'] ?? 0);
        $ventasTotalesFloat = (float) ($sumRow['ventas_totales'] ?? 0);
        $ticketPromedio = $entregados > 0 ? ($ventasTotalesFloat / $entregados) : 0.0;

        // 2. Conteo por estado
        $statusStmt = $pdo->prepare(
            'SELECT estado, COUNT(*) AS cantidad, COALESCE(SUM(total), 0.00) AS monto
             FROM pedido
             WHERE fecha_hora BETWEEN :desde AND :hasta
             GROUP BY estado'
        );
        $statusStmt->execute([':desde' => $desdeDt, ':hasta' => $hastaDt]);
        $porEstado = [];
        foreach ($statusStmt->fetchAll() as $r) {
            $porEstado[] = [
                'estado' => (string) $r['estado'],
                'cantidad' => (int) $r['cantidad'],
                'monto' => CalculationService::formatMoney($r['monto']),
            ];
        }

        // 3. Desglose por método de pago (solo ventas entregadas)
        $payStmt = $pdo->prepare(
            "SELECT pg.metodo_pago, COUNT(DISTINCT p.id_pedido) AS pedidos, COALESCE(SUM(p.total), 0.00) AS monto
             FROM pedido p
             INNER JOIN pago pg ON pg.id_pago = (
                 SELECT MAX(pg2.id_pago) FROM pago pg2 WHERE pg2.id_pedido = p.id_pedido
             )
             WHERE p.fecha_hora BETWEEN :desde AND :hasta AND p.estado = 'ENTREGADO'
             GROUP BY pg.metodo_pago"
        );
        $payStmt->execute([':desde' => $desdeDt, ':hasta' => $hastaDt]);
        $porMetodoPago = array_map(static fn (array $r): array => [
            'metodo_pago' => (string) $r['metodo_pago'],
            'pedidos' => (int) $r['pedidos'],
            'monto' => CalculationService::formatMoney($r['monto']),
        ], $payStmt->fetchAll());

        // 4. Productos más vendidos (solo pedidos entregados)
        $topStmt = $pdo->prepare(
            "SELECT
                pr.id_producto,
                pr.nombre,
                pr.categoria,
                SUM(d.cantidad) AS unidades_vendidas,
                COALESCE(SUM(d.subtotal_linea), 0.00) AS ingresos
             FROM detalle_pedido d
             INNER JOIN pedido p ON p.id_pedido = d.id_pedido
             INNER JOIN producto pr ON pr.id_producto = d.id_producto
             WHERE p.fecha_hora BETWEEN :desde AND :hasta AND p.estado = 'ENTREGADO'
             GROUP BY pr.id_producto, pr.nombre, pr.categoria
             ORDER BY unidades_vendidas DESC, ingresos DESC
             LIMIT 10"
        );
        $topStmt->execute([':desde' => $desdeDt, ':hasta' => $hastaDt]);
        $topProductos = array_map(static fn (array $r): array => [
            'id_producto' => (int) $r['id_producto'],
            'nombre' => (string) $r['nombre'],
            'categoria' => (string) $r['categoria'],
            'unidades_vendidas' => (int) $r['unidades_vendidas'],
            'ingresos' => CalculationService::formatMoney($r['ingresos']),
        ], $topStmt->fetchAll());

        // 5. Historial detallado del rango
        $histStmt = $pdo->prepare(
            "SELECT
                p.id_pedido,
                p.fecha_hora,
                p.estado,
                p.subtotal,
                p.costo_envio,
                p.total,
                c.nombre AS cliente_nombre,
                c.telefono AS cliente_telefono,
                z.nombre_zona,
                r.nombre AS repartidor_nombre,
                pg.metodo_pago,
                pg.estado_pago
             FROM pedido p
             INNER JOIN cliente c ON c.id_cliente = p.id_cliente
             INNER JOIN zona_envio z ON z.id_zona = c.id_zona
             LEFT JOIN repartidor r ON r.id_repartidor = p.id_repartidor
             LEFT JOIN pago pg ON pg.id_pago = (
                 SELECT MAX(pg2.id_pago) FROM pago pg2 WHERE pg2.id_pedido = p.id_pedido
             )
             WHERE p.fecha_hora BETWEEN :desde AND :hasta
             ORDER BY p.fecha_hora DESC
             LIMIT 200"
        );
        $histStmt->execute([':desde' => $desdeDt, ':hasta' => $hastaDt]);
        $historial = array_map(static fn (array $r): array => [
            'id_pedido' => (int) $r['id_pedido'],
            'fecha_hora' => (string) $r['fecha_hora'],
            'estado' => (string) $r['estado'],
            'subtotal' => CalculationService::formatMoney($r['subtotal']),
            'costo_envio' => CalculationService::formatMoney($r['costo_envio']),
            'total' => CalculationService::formatMoney($r['total']),
            'cliente_nombre' => (string) $r['cliente_nombre'],
            'cliente_telefono' => (string) $r['cliente_telefono'],
            'nombre_zona' => (string) $r['nombre_zona'],
            'repartidor_nombre' => $r['repartidor_nombre'] !== null ? (string) $r['repartidor_nombre'] : null,
            'metodo_pago' => $r['metodo_pago'] !== null ? (string) $r['metodo_pago'] : null,
            'estado_pago' => $r['estado_pago'] !== null ? (string) $r['estado_pago'] : null,
        ], $histStmt->fetchAll());

        Response::ok([
            'rango' => ['desde' => $desde, 'hasta' => $hasta],
            'resumen' => [
                'total_pedidos' => (int) ($sumRow['total_pedidos'] ?? 0),
                'pedidos_entregados' => $entregados,
                'pedidos_cancelados' => (int) ($sumRow['pedidos_cancelados'] ?? 0),
                'ventas_totales' => CalculationService::formatMoney($sumRow['ventas_totales'] ?? 0),
                'ventas_comida' => CalculationService::formatMoney($sumRow['ventas_comida'] ?? 0),
                'total_envios' => CalculationService::formatMoney($sumRow['total_envios'] ?? 0),
                'ticket_promedio' => CalculationService::formatMoney($ticketPromedio),
            ],
            'por_estado' => $porEstado,
            'por_metodo_pago' => $porMetodoPago,
            'top_productos' => $topProductos,
            'historial' => $historial,
        ]);
    }

    /**
     * Exporta reportes directamente como archivo CSV UTF-8 con BOM desde el servidor.
     * Parámetros: ?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&tipo=historial|productos
     */
    public function exportarCsv(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);

        $today = date('Y-m-d');
        $desde = isset($request->query['desde']) && trim((string) $request->query['desde']) !== ''
            ? self::validateDate(trim((string) $request->query['desde']), 'desde')
            : $today;
        $hasta = isset($request->query['hasta']) && trim((string) $request->query['hasta']) !== ''
            ? self::validateDate(trim((string) $request->query['hasta']), 'hasta')
            : $today;

        if ($desde > $hasta) {
            throw new ApiException(422, 'INVALID_DATE_RANGE', 'La fecha "desde" no puede ser mayor que la fecha "hasta".');
        }

        $tipo = strtolower(trim((string) ($request->query['tipo'] ?? 'historial')));
        if (!in_array($tipo, ['historial', 'productos'], true)) {
            throw new ApiException(422, 'INVALID_EXPORT_TYPE', 'Tipo de exportación inválido. Usa historial o productos.');
        }

        $desdeDt = "{$desde} 00:00:00";
        $hastaDt = "{$hasta} 23:59:59";
        $pdo = Database::getConnection();

        Response::sendCorsHeaders();
        $filename = sprintf('pedidos_comida_%s_%s_a_%s.csv', $tipo, $desde, $hasta);
        header('Content-Type: text/csv; charset=utf-8');
        header("Content-Disposition: attachment; filename=\"{$filename}\"");

        $out = fopen('php://output', 'wb');
        if ($out === false) {
            throw new ApiException(500, 'EXPORT_ERROR', 'No se pudo abrir el flujo de salida CSV.');
        }

        // UTF-8 BOM para correcta visualización de acentos en Excel
        fwrite($out, "\xEF\xBB\xBF");

        if ($tipo === 'productos') {
            fputcsv($out, ['ID Producto', 'Producto', 'Categoría', 'Unidades Vendidas', 'Ingresos ($)'], ',', '"', '');
            $stmt = $pdo->prepare(
                "SELECT pr.id_producto, pr.nombre, pr.categoria,
                        SUM(d.cantidad) AS unidades_vendidas,
                        COALESCE(SUM(d.subtotal_linea), 0.00) AS ingresos
                 FROM detalle_pedido d
                 INNER JOIN pedido p ON p.id_pedido = d.id_pedido
                 INNER JOIN producto pr ON pr.id_producto = d.id_producto
                 WHERE p.fecha_hora BETWEEN :desde AND :hasta AND p.estado = 'ENTREGADO'
                 GROUP BY pr.id_producto, pr.nombre, pr.categoria
                 ORDER BY unidades_vendidas DESC, ingresos DESC"
            );
            $stmt->execute([':desde' => $desdeDt, ':hasta' => $hastaDt]);
            foreach ($stmt->fetchAll() as $r) {
                fputcsv($out, [
                    (int) $r['id_producto'],
                    self::safeCsvValue((string) $r['nombre']),
                    self::safeCsvValue((string) $r['categoria']),
                    (int) $r['unidades_vendidas'],
                    CalculationService::formatMoney($r['ingresos']),
                ], ',', '"', '');
            }
        } else {
            fputcsv($out, [
                'ID Pedido',
                'Fecha y Hora',
                'Cliente',
                'Teléfono',
                'Zona',
                'Repartidor',
                'Método Pago',
                'Estado Pago',
                'Estado Pedido',
                'Subtotal ($)',
                'Envío ($)',
                'Total ($)',
            ], ',', '"', '');

            $stmt = $pdo->prepare(
                "SELECT p.id_pedido, p.fecha_hora, c.nombre AS cliente_nombre, c.telefono AS cliente_telefono,
                        z.nombre_zona, r.nombre AS repartidor_nombre, pg.metodo_pago, pg.estado_pago,
                        p.estado, p.subtotal, p.costo_envio, p.total
                 FROM pedido p
                 INNER JOIN cliente c ON c.id_cliente = p.id_cliente
                 INNER JOIN zona_envio z ON z.id_zona = c.id_zona
                 LEFT JOIN repartidor r ON r.id_repartidor = p.id_repartidor
                 LEFT JOIN pago pg ON pg.id_pago = (
                     SELECT MAX(pg2.id_pago) FROM pago pg2 WHERE pg2.id_pedido = p.id_pedido
                 )
                 WHERE p.fecha_hora BETWEEN :desde AND :hasta
                 ORDER BY p.fecha_hora DESC"
            );
            $stmt->execute([':desde' => $desdeDt, ':hasta' => $hastaDt]);
            foreach ($stmt->fetchAll() as $r) {
                fputcsv($out, [
                    (int) $r['id_pedido'],
                    (string) $r['fecha_hora'],
                    self::safeCsvValue((string) $r['cliente_nombre']),
                    self::safeCsvValue((string) $r['cliente_telefono']),
                    self::safeCsvValue((string) $r['nombre_zona']),
                    self::safeCsvValue((string) ($r['repartidor_nombre'] ?? '')),
                    (string) ($r['metodo_pago'] ?? ''),
                    (string) ($r['estado_pago'] ?? ''),
                    (string) $r['estado'],
                    CalculationService::formatMoney($r['subtotal']),
                    CalculationService::formatMoney($r['costo_envio']),
                    CalculationService::formatMoney($r['total']),
                ], ',', '"', '');
            }
        }

        fclose($out);
        exit;
    }

    private static function safeCsvValue(string $value): string
    {
        if ($value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'" . $value;
        }
        return $value;
    }
}
