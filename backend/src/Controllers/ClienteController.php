<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Config\Database;
use App\Core\ApiException;
use App\Core\Auth;
use App\Core\Request;
use App\Core\Response;
use App\Services\CalculationService;

final class ClienteController
{
    private static function normalizePhone(string $raw): string
    {
        $digits = preg_replace('/\D+/', '', $raw);
        return is_string($digits) ? $digits : '';
    }

    public function index(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);
        $pdo = Database::getConnection();

        $telefonoParam = isset($request->query['telefono']) ? trim((string) $request->query['telefono']) : '';
        $searchParam = isset($request->query['q']) ? trim((string) $request->query['q']) : '';

        if ($telefonoParam !== '') {
            $normalized = self::normalizePhone($telefonoParam);
            if ($normalized === '') {
                Response::ok(['found' => false, 'cliente' => null, 'matches' => []]);
            }

            // Busca coincidencia exacta o últimos 10 dígitos para tolerar prefijo +52
            $last10 = strlen($normalized) > 10 ? substr($normalized, -10) : $normalized;

            $exactStmt = $pdo->prepare(
                'SELECT c.id_cliente, c.id_zona, c.nombre, c.telefono, c.direccion, c.referencias, c.creado_en,
                        z.nombre_zona, z.costo_envio
                 FROM cliente c
                 INNER JOIN zona_envio z ON z.id_zona = c.id_zona
                 WHERE c.telefono = :exact OR c.telefono = :last10
                 LIMIT 1'
            );
            $exactStmt->execute([':exact' => $normalized, ':last10' => $last10]);
            $exact = $exactStmt->fetch();

            $matchesStmt = $pdo->prepare(
                'SELECT c.id_cliente, c.id_zona, c.nombre, c.telefono, c.direccion, c.referencias, c.creado_en,
                        z.nombre_zona, z.costo_envio
                 FROM cliente c
                 INNER JOIN zona_envio z ON z.id_zona = c.id_zona
                 WHERE c.telefono LIKE :like
                 ORDER BY c.nombre ASC
                 LIMIT 10'
            );
            $matchesStmt->execute([':like' => "%{$normalized}%"]);
            $matches = array_map([self::class, 'formatClient'], $matchesStmt->fetchAll());

            Response::ok([
                'found' => $exact !== false,
                'cliente' => $exact !== false ? self::formatClient($exact) : null,
                'matches' => $matches,
            ]);
        }

        $where = '';
        $params = [];
        if ($searchParam !== '') {
            $where = 'WHERE c.nombre LIKE :q1 OR c.telefono LIKE :q2 OR c.direccion LIKE :q3 OR z.nombre_zona LIKE :q4';
            $like = "%{$searchParam}%";
            $params = [':q1' => $like, ':q2' => $like, ':q3' => $like, ':q4' => $like];
        }

        $stmt = $pdo->prepare(
            "SELECT c.id_cliente, c.id_zona, c.nombre, c.telefono, c.direccion, c.referencias, c.creado_en,
                    z.nombre_zona, z.costo_envio,
                    (SELECT COUNT(*) FROM pedido p WHERE p.id_cliente = c.id_cliente) AS total_pedidos
             FROM cliente c
             INNER JOIN zona_envio z ON z.id_zona = c.id_zona
             {$where}
             ORDER BY c.creado_en DESC, c.id_cliente DESC
             LIMIT 150"
        );
        $stmt->execute($params);
        $rows = array_map([self::class, 'formatClient'], $stmt->fetchAll());

        Response::ok($rows);
    }

    public function show(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);
        $idCliente = $request->paramInt('id');

        $pdo = Database::getConnection();
        $stmt = $pdo->prepare(
            'SELECT c.id_cliente, c.id_zona, c.nombre, c.telefono, c.direccion, c.referencias, c.creado_en,
                    z.nombre_zona, z.costo_envio
             FROM cliente c
             INNER JOIN zona_envio z ON z.id_zona = c.id_zona
             WHERE c.id_cliente = :id
             LIMIT 1'
        );
        $stmt->execute([':id' => $idCliente]);
        $row = $stmt->fetch();
        if (!$row) {
            throw new ApiException(404, 'CLIENT_NOT_FOUND', "No existe el cliente #{$idCliente}.");
        }

        $histStmt = $pdo->prepare(
            'SELECT id_pedido, fecha_hora, estado, subtotal, costo_envio, total
             FROM pedido
             WHERE id_cliente = :id
             ORDER BY fecha_hora DESC
             LIMIT 50'
        );
        $histStmt->execute([':id' => $idCliente]);
        $historial = array_map(static fn (array $p): array => [
            'id_pedido' => (int) $p['id_pedido'],
            'fecha_hora' => (string) $p['fecha_hora'],
            'estado' => (string) $p['estado'],
            'subtotal' => CalculationService::formatMoney($p['subtotal']),
            'costo_envio' => CalculationService::formatMoney($p['costo_envio']),
            'total' => CalculationService::formatMoney($p['total']),
        ], $histStmt->fetchAll());

        $client = self::formatClient($row);
        $client['historial_pedidos'] = $historial;

        Response::ok($client);
    }

    public function store(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);

        $nombre = trim((string) ($request->body['nombre'] ?? ''));
        $telefono = self::normalizePhone((string) ($request->body['telefono'] ?? ''));
        $direccion = trim((string) ($request->body['direccion'] ?? ''));
        $referencias = trim((string) ($request->body['referencias'] ?? ''));
        $idZona = isset($request->body['id_zona']) && is_numeric($request->body['id_zona'])
            ? (int) $request->body['id_zona']
            : 0;

        if ($nombre === '' || mb_strlen($nombre) > 120) {
            throw new ApiException(422, 'INVALID_NAME', 'El nombre del cliente es obligatorio (máx. 120 caracteres).');
        }
        if ($telefono === '' || strlen($telefono) < 7 || strlen($telefono) > 20) {
            throw new ApiException(422, 'INVALID_PHONE', 'Ingresa un número de WhatsApp válido (7 a 20 dígitos).');
        }
        if ($direccion === '' || mb_strlen($direccion) > 255) {
            throw new ApiException(422, 'INVALID_ADDRESS', 'La dirección es obligatoria (máx. 255 caracteres).');
        }
        if ($idZona <= 0) {
            throw new ApiException(422, 'INVALID_ZONE', 'Debes seleccionar una zona de envío.');
        }

        $pdo = Database::getConnection();
        $zoneStmt = $pdo->prepare('SELECT id_zona, nombre_zona, costo_envio FROM zona_envio WHERE id_zona = :id');
        $zoneStmt->execute([':id' => $idZona]);
        $zone = $zoneStmt->fetch();
        if (!$zone) {
            throw new ApiException(422, 'ZONE_NOT_FOUND', 'La zona de envío seleccionada no existe.');
        }

        $stmt = $pdo->prepare(
            'INSERT INTO cliente (id_zona, nombre, telefono, direccion, referencias)
             VALUES (:id_zona, :nombre, :telefono, :direccion, :referencias)'
        );
        $stmt->execute([
            ':id_zona' => $idZona,
            ':nombre' => $nombre,
            ':telefono' => $telefono,
            ':direccion' => $direccion,
            ':referencias' => $referencias !== '' ? $referencias : null,
        ]);

        $newId = (int) $pdo->lastInsertId();
        $fetch = $pdo->prepare(
            'SELECT c.id_cliente, c.id_zona, c.nombre, c.telefono, c.direccion, c.referencias, c.creado_en,
                    z.nombre_zona, z.costo_envio
             FROM cliente c
             INNER JOIN zona_envio z ON z.id_zona = c.id_zona
             WHERE c.id_cliente = :id'
        );
        $fetch->execute([':id' => $newId]);

        Response::ok(self::formatClient($fetch->fetch() ?: []), 201);
    }

    public function update(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);
        $idCliente = $request->paramInt('id');

        $nombre = trim((string) ($request->body['nombre'] ?? ''));
        $telefono = self::normalizePhone((string) ($request->body['telefono'] ?? ''));
        $direccion = trim((string) ($request->body['direccion'] ?? ''));
        $referencias = trim((string) ($request->body['referencias'] ?? ''));
        $idZona = isset($request->body['id_zona']) && is_numeric($request->body['id_zona'])
            ? (int) $request->body['id_zona']
            : 0;

        if ($nombre === '' || mb_strlen($nombre) > 120) {
            throw new ApiException(422, 'INVALID_NAME', 'El nombre del cliente es obligatorio.');
        }
        if ($telefono === '' || strlen($telefono) < 7 || strlen($telefono) > 20) {
            throw new ApiException(422, 'INVALID_PHONE', 'Ingresa un número de WhatsApp válido (7 a 20 dígitos).');
        }
        if ($direccion === '' || mb_strlen($direccion) > 255) {
            throw new ApiException(422, 'INVALID_ADDRESS', 'La dirección es obligatoria.');
        }
        if ($idZona <= 0) {
            throw new ApiException(422, 'INVALID_ZONE', 'Debes seleccionar una zona de envío.');
        }

        $pdo = Database::getConnection();
        $exists = $pdo->prepare('SELECT id_cliente FROM cliente WHERE id_cliente = :id');
        $exists->execute([':id' => $idCliente]);
        if (!$exists->fetch()) {
            throw new ApiException(404, 'CLIENT_NOT_FOUND', "No existe el cliente #{$idCliente}.");
        }

        $zoneStmt = $pdo->prepare('SELECT id_zona FROM zona_envio WHERE id_zona = :id');
        $zoneStmt->execute([':id' => $idZona]);
        if (!$zoneStmt->fetch()) {
            throw new ApiException(422, 'ZONE_NOT_FOUND', 'La zona de envío seleccionada no existe.');
        }

        $stmt = $pdo->prepare(
            'UPDATE cliente
             SET id_zona = :id_zona, nombre = :nombre, telefono = :telefono, direccion = :direccion, referencias = :referencias
             WHERE id_cliente = :id'
        );
        $stmt->execute([
            ':id_zona' => $idZona,
            ':nombre' => $nombre,
            ':telefono' => $telefono,
            ':direccion' => $direccion,
            ':referencias' => $referencias !== '' ? $referencias : null,
            ':id' => $idCliente,
        ]);

        $fetch = $pdo->prepare(
            'SELECT c.id_cliente, c.id_zona, c.nombre, c.telefono, c.direccion, c.referencias, c.creado_en,
                    z.nombre_zona, z.costo_envio
             FROM cliente c
             INNER JOIN zona_envio z ON z.id_zona = c.id_zona
             WHERE c.id_cliente = :id'
        );
        $fetch->execute([':id' => $idCliente]);

        Response::ok(self::formatClient($fetch->fetch() ?: []));
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function formatClient(array $row): array
    {
        $result = [
            'id_cliente' => (int) $row['id_cliente'],
            'id_zona' => (int) $row['id_zona'],
            'nombre' => (string) $row['nombre'],
            'telefono' => (string) $row['telefono'],
            'direccion' => (string) $row['direccion'],
            'referencias' => $row['referencias'] !== null ? (string) $row['referencias'] : null,
            'creado_en' => (string) $row['creado_en'],
            'nombre_zona' => (string) $row['nombre_zona'],
            'costo_envio' => CalculationService::formatMoney($row['costo_envio']),
        ];
        if (array_key_exists('total_pedidos', $row)) {
            $result['total_pedidos'] = (int) $row['total_pedidos'];
        }
        return $result;
    }
}
