<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Config\Database;
use App\Core\ApiException;
use App\Core\Auth;
use App\Core\Request;
use App\Core\Response;

final class RepartidorController
{
    public function index(Request $request): void
    {
        Auth::requireAuth($request);
        $pdo = Database::getConnection();

        $where = '';
        if (isset($request->query['disponible']) && (string) $request->query['disponible'] === '1') {
            $where = 'WHERE r.disponible = 1';
        }

        $stmt = $pdo->query(
            "SELECT r.id_repartidor, r.nombre, r.telefono, r.vehiculo, r.disponible,
                    (SELECT COUNT(*) FROM pedido p WHERE p.id_repartidor = r.id_repartidor AND p.estado = 'EN_CAMINO') AS entregas_activas,
                    (SELECT COUNT(*) FROM pedido p WHERE p.id_repartidor = r.id_repartidor AND p.estado = 'ENTREGADO' AND DATE(p.fecha_hora) = CURDATE()) AS entregados_hoy
             FROM repartidor r
             {$where}
             ORDER BY r.disponible DESC, r.nombre ASC"
        );

        $rows = array_map(static fn (array $r): array => [
            'id_repartidor' => (int) $r['id_repartidor'],
            'nombre' => (string) $r['nombre'],
            'telefono' => (string) $r['telefono'],
            'vehiculo' => $r['vehiculo'] !== null ? (string) $r['vehiculo'] : null,
            'disponible' => (bool) $r['disponible'],
            'entregas_activas' => (int) $r['entregas_activas'],
            'entregados_hoy' => (int) $r['entregados_hoy'],
        ], $stmt->fetchAll());

        Response::ok($rows);
    }

    public function store(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);

        $nombre = trim((string) ($request->body['nombre'] ?? ''));
        $telefono = preg_replace('/\D+/', '', (string) ($request->body['telefono'] ?? '')) ?: '';
        $vehiculo = trim((string) ($request->body['vehiculo'] ?? ''));
        $disponible = isset($request->body['disponible']) ? (bool) $request->body['disponible'] : true;

        if ($nombre === '' || mb_strlen($nombre) > 120) {
            throw new ApiException(422, 'INVALID_NAME', 'El nombre del repartidor es obligatorio.');
        }
        if ($telefono === '' || strlen($telefono) < 7 || strlen($telefono) > 20) {
            throw new ApiException(422, 'INVALID_PHONE', 'Ingresa un teléfono válido (7 a 20 dígitos).');
        }

        $pdo = Database::getConnection();
        $stmt = $pdo->prepare(
            'INSERT INTO repartidor (nombre, telefono, vehiculo, disponible)
             VALUES (:nombre, :telefono, :vehiculo, :disponible)'
        );
        $stmt->execute([
            ':nombre' => $nombre,
            ':telefono' => $telefono,
            ':vehiculo' => $vehiculo !== '' ? $vehiculo : null,
            ':disponible' => $disponible ? 1 : 0,
        ]);

        Response::ok([
            'id_repartidor' => (int) $pdo->lastInsertId(),
            'nombre' => $nombre,
            'telefono' => $telefono,
            'vehiculo' => $vehiculo !== '' ? $vehiculo : null,
            'disponible' => $disponible,
            'entregas_activas' => 0,
            'entregados_hoy' => 0,
        ], 201);
    }

    public function update(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);
        $idRepartidor = $request->paramInt('id');

        $nombre = trim((string) ($request->body['nombre'] ?? ''));
        $telefono = preg_replace('/\D+/', '', (string) ($request->body['telefono'] ?? '')) ?: '';
        $vehiculo = trim((string) ($request->body['vehiculo'] ?? ''));
        $disponible = isset($request->body['disponible']) ? (bool) $request->body['disponible'] : true;

        if ($nombre === '' || mb_strlen($nombre) > 120) {
            throw new ApiException(422, 'INVALID_NAME', 'El nombre del repartidor es obligatorio.');
        }
        if ($telefono === '' || strlen($telefono) < 7 || strlen($telefono) > 20) {
            throw new ApiException(422, 'INVALID_PHONE', 'Ingresa un teléfono válido (7 a 20 dígitos).');
        }

        $pdo = Database::getConnection();
        $exists = $pdo->prepare('SELECT id_repartidor FROM repartidor WHERE id_repartidor = :id');
        $exists->execute([':id' => $idRepartidor]);
        if (!$exists->fetch()) {
            throw new ApiException(404, 'DRIVER_NOT_FOUND', "No existe el repartidor #{$idRepartidor}.");
        }

        $stmt = $pdo->prepare(
            'UPDATE repartidor
             SET nombre = :nombre, telefono = :telefono, vehiculo = :vehiculo, disponible = :disponible
             WHERE id_repartidor = :id'
        );
        $stmt->execute([
            ':nombre' => $nombre,
            ':telefono' => $telefono,
            ':vehiculo' => $vehiculo !== '' ? $vehiculo : null,
            ':disponible' => $disponible ? 1 : 0,
            ':id' => $idRepartidor,
        ]);

        Response::ok([
            'id_repartidor' => $idRepartidor,
            'nombre' => $nombre,
            'telefono' => $telefono,
            'vehiculo' => $vehiculo !== '' ? $vehiculo : null,
            'disponible' => $disponible,
        ]);
    }

    public function toggleAvailability(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);
        $idRepartidor = $request->paramInt('id');

        if (!array_key_exists('disponible', $request->body)) {
            throw new ApiException(422, 'MISSING_FIELD', "El campo 'disponible' es obligatorio.");
        }
        $disponible = (bool) $request->body['disponible'];

        $pdo = Database::getConnection();
        $stmt = $pdo->prepare('UPDATE repartidor SET disponible = :disp WHERE id_repartidor = :id');
        $stmt->execute([':disp' => $disponible ? 1 : 0, ':id' => $idRepartidor]);

        $fetch = $pdo->prepare('SELECT id_repartidor, nombre, telefono, vehiculo, disponible FROM repartidor WHERE id_repartidor = :id');
        $fetch->execute([':id' => $idRepartidor]);
        $row = $fetch->fetch();
        if (!$row) {
            throw new ApiException(404, 'DRIVER_NOT_FOUND', "No existe el repartidor #{$idRepartidor}.");
        }

        Response::ok([
            'id_repartidor' => (int) $row['id_repartidor'],
            'nombre' => (string) $row['nombre'],
            'telefono' => (string) $row['telefono'],
            'vehiculo' => $row['vehiculo'] !== null ? (string) $row['vehiculo'] : null,
            'disponible' => (bool) $row['disponible'],
        ]);
    }
}
