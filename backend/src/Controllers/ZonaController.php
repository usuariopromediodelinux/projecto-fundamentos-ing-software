<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Config\Database;
use App\Core\ApiException;
use App\Core\Auth;
use App\Core\Request;
use App\Core\Response;
use App\Services\CalculationService;

final class ZonaController
{
    public function index(Request $request): void
    {
        Auth::requireAuth($request);
        $pdo = Database::getConnection();

        $stmt = $pdo->query(
            'SELECT z.id_zona, z.nombre_zona, z.costo_envio,
                    (SELECT COUNT(*) FROM cliente c WHERE c.id_zona = z.id_zona) AS total_clientes
             FROM zona_envio z
             ORDER BY z.nombre_zona ASC'
        );

        $rows = array_map(static fn (array $r): array => [
            'id_zona' => (int) $r['id_zona'],
            'nombre_zona' => (string) $r['nombre_zona'],
            'costo_envio' => CalculationService::formatMoney($r['costo_envio']),
            'total_clientes' => (int) $r['total_clientes'],
        ], $stmt->fetchAll());

        Response::ok($rows);
    }

    public function store(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);

        $nombre = trim((string) ($request->body['nombre_zona'] ?? ''));
        $costoRaw = $request->body['costo_envio'] ?? null;

        if ($nombre === '' || mb_strlen($nombre) > 100) {
            throw new ApiException(422, 'INVALID_ZONE_NAME', 'El nombre de la zona es obligatorio (máx. 100 caracteres).');
        }
        if ($costoRaw === null || !is_numeric($costoRaw) || (float) $costoRaw < 0) {
            throw new ApiException(422, 'INVALID_SHIPPING_FEE', 'El costo de envío debe ser un número mayor o igual a 0.');
        }

        $costo = CalculationService::formatMoney($costoRaw);
        $pdo = Database::getConnection();
        $stmt = $pdo->prepare('INSERT INTO zona_envio (nombre_zona, costo_envio) VALUES (:nombre, :costo)');
        $stmt->execute([':nombre' => $nombre, ':costo' => $costo]);

        Response::ok([
            'id_zona' => (int) $pdo->lastInsertId(),
            'nombre_zona' => $nombre,
            'costo_envio' => $costo,
            'total_clientes' => 0,
        ], 201);
    }

    public function update(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);
        $idZona = $request->paramInt('id');

        $nombre = trim((string) ($request->body['nombre_zona'] ?? ''));
        $costoRaw = $request->body['costo_envio'] ?? null;

        if ($nombre === '' || mb_strlen($nombre) > 100) {
            throw new ApiException(422, 'INVALID_ZONE_NAME', 'El nombre de la zona es obligatorio (máx. 100 caracteres).');
        }
        if ($costoRaw === null || !is_numeric($costoRaw) || (float) $costoRaw < 0) {
            throw new ApiException(422, 'INVALID_SHIPPING_FEE', 'El costo de envío debe ser un número mayor o igual a 0.');
        }

        $costo = CalculationService::formatMoney($costoRaw);
        $pdo = Database::getConnection();

        $check = $pdo->prepare('SELECT id_zona FROM zona_envio WHERE id_zona = :id');
        $check->execute([':id' => $idZona]);
        if (!$check->fetch()) {
            throw new ApiException(404, 'ZONE_NOT_FOUND', "No existe la zona #{$idZona}.");
        }

        $stmt = $pdo->prepare(
            'UPDATE zona_envio SET nombre_zona = :nombre, costo_envio = :costo WHERE id_zona = :id'
        );
        $stmt->execute([':nombre' => $nombre, ':costo' => $costo, ':id' => $idZona]);

        Response::ok([
            'id_zona' => $idZona,
            'nombre_zona' => $nombre,
            'costo_envio' => $costo,
        ]);
    }

    public function destroy(Request $request): void
    {
        Auth::requireRoles($request, ['ADMIN']);
        $idZona = $request->paramInt('id');

        $pdo = Database::getConnection();
        $check = $pdo->prepare('SELECT COUNT(*) AS cnt FROM cliente WHERE id_zona = :id');
        $check->execute([':id' => $idZona]);
        if ((int) ($check->fetch()['cnt'] ?? 0) > 0) {
            throw new ApiException(
                409,
                'ZONE_IN_USE',
                'No se puede eliminar esta zona porque tiene clientes asociados (ON DELETE RESTRICT). Actualiza su tarifa o reasigna los clientes.'
            );
        }

        $stmt = $pdo->prepare('DELETE FROM zona_envio WHERE id_zona = :id');
        $stmt->execute([':id' => $idZona]);
        if ($stmt->rowCount() === 0) {
            throw new ApiException(404, 'ZONE_NOT_FOUND', "No existe la zona #{$idZona}.");
        }

        Response::ok(['deleted' => true, 'id_zona' => $idZona]);
    }
}
