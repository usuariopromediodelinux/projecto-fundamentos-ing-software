<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Config\Database;
use App\Core\ApiException;
use App\Core\Auth;
use App\Core\Request;
use App\Core\Response;
use App\Services\CalculationService;

final class ProductoController
{
    public function index(Request $request): void
    {
        Auth::requireAuth($request);
        $pdo = Database::getConnection();

        $where = [];
        $params = [];

        if (isset($request->query['solo_disponibles']) && (string) $request->query['solo_disponibles'] === '1') {
            $where[] = 'disponible = 1';
        }
        if (!empty($request->query['categoria'])) {
            $where[] = 'categoria = :categoria';
            $params[':categoria'] = trim((string) $request->query['categoria']);
        }
        if (!empty($request->query['q'])) {
            $where[] = '(nombre LIKE :q1 OR categoria LIKE :q2)';
            $like = '%' . trim((string) $request->query['q']) . '%';
            $params[':q1'] = $like;
            $params[':q2'] = $like;
        }

        $whereSql = $where === [] ? '' : 'WHERE ' . implode(' AND ', $where);
        $stmt = $pdo->prepare(
            "SELECT id_producto, nombre, categoria, precio_actual, disponible
             FROM producto
             {$whereSql}
             ORDER BY categoria ASC, nombre ASC"
        );
        $stmt->execute($params);

        $rows = array_map(static fn (array $p): array => [
            'id_producto' => (int) $p['id_producto'],
            'nombre' => (string) $p['nombre'],
            'categoria' => (string) $p['categoria'],
            'precio_actual' => CalculationService::formatMoney($p['precio_actual']),
            'disponible' => (bool) $p['disponible'],
        ], $stmt->fetchAll());

        Response::ok($rows);
    }

    public function store(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);

        $nombre = trim((string) ($request->body['nombre'] ?? ''));
        $categoria = trim((string) ($request->body['categoria'] ?? ''));
        $precioRaw = $request->body['precio_actual'] ?? null;
        $disponible = isset($request->body['disponible']) ? (bool) $request->body['disponible'] : true;

        if ($nombre === '' || mb_strlen($nombre) > 120) {
            throw new ApiException(422, 'INVALID_PRODUCT_NAME', 'El nombre del producto es obligatorio (máx. 120 caracteres).');
        }
        if ($categoria === '' || mb_strlen($categoria) > 80) {
            throw new ApiException(422, 'INVALID_CATEGORY', 'La categoría es obligatoria (máx. 80 caracteres).');
        }
        if ($precioRaw === null || !is_numeric($precioRaw) || (float) $precioRaw < 0) {
            throw new ApiException(422, 'INVALID_PRICE', 'El precio debe ser un número mayor o igual a 0.');
        }

        $precio = CalculationService::formatMoney($precioRaw);
        $pdo = Database::getConnection();
        $stmt = $pdo->prepare(
            'INSERT INTO producto (nombre, categoria, precio_actual, disponible)
             VALUES (:nombre, :categoria, :precio, :disponible)'
        );
        $stmt->execute([
            ':nombre' => $nombre,
            ':categoria' => $categoria,
            ':precio' => $precio,
            ':disponible' => $disponible ? 1 : 0,
        ]);

        Response::ok([
            'id_producto' => (int) $pdo->lastInsertId(),
            'nombre' => $nombre,
            'categoria' => $categoria,
            'precio_actual' => $precio,
            'disponible' => $disponible,
        ], 201);
    }

    public function update(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);
        $idProducto = $request->paramInt('id');

        $nombre = trim((string) ($request->body['nombre'] ?? ''));
        $categoria = trim((string) ($request->body['categoria'] ?? ''));
        $precioRaw = $request->body['precio_actual'] ?? null;
        $disponible = isset($request->body['disponible']) ? (bool) $request->body['disponible'] : true;

        if ($nombre === '' || mb_strlen($nombre) > 120) {
            throw new ApiException(422, 'INVALID_PRODUCT_NAME', 'El nombre del producto es obligatorio.');
        }
        if ($categoria === '' || mb_strlen($categoria) > 80) {
            throw new ApiException(422, 'INVALID_CATEGORY', 'La categoría es obligatoria.');
        }
        if ($precioRaw === null || !is_numeric($precioRaw) || (float) $precioRaw < 0) {
            throw new ApiException(422, 'INVALID_PRICE', 'El precio debe ser un número mayor o igual a 0.');
        }

        $pdo = Database::getConnection();
        $exists = $pdo->prepare('SELECT id_producto FROM producto WHERE id_producto = :id');
        $exists->execute([':id' => $idProducto]);
        if (!$exists->fetch()) {
            throw new ApiException(404, 'PRODUCT_NOT_FOUND', "No existe el producto #{$idProducto}.");
        }

        $precio = CalculationService::formatMoney($precioRaw);
        $stmt = $pdo->prepare(
            'UPDATE producto
             SET nombre = :nombre, categoria = :categoria, precio_actual = :precio, disponible = :disponible
             WHERE id_producto = :id'
        );
        $stmt->execute([
            ':nombre' => $nombre,
            ':categoria' => $categoria,
            ':precio' => $precio,
            ':disponible' => $disponible ? 1 : 0,
            ':id' => $idProducto,
        ]);

        Response::ok([
            'id_producto' => $idProducto,
            'nombre' => $nombre,
            'categoria' => $categoria,
            'precio_actual' => $precio,
            'disponible' => $disponible,
        ]);
    }

    public function toggleAvailability(Request $request): void
    {
        Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);
        $idProducto = $request->paramInt('id');

        if (!array_key_exists('disponible', $request->body)) {
            throw new ApiException(422, 'MISSING_FIELD', "El campo 'disponible' (boolean) es obligatorio.");
        }
        $disponible = (bool) $request->body['disponible'];

        $pdo = Database::getConnection();
        $stmt = $pdo->prepare('UPDATE producto SET disponible = :disp WHERE id_producto = :id');
        $stmt->execute([':disp' => $disponible ? 1 : 0, ':id' => $idProducto]);

        $check = $pdo->prepare('SELECT id_producto, nombre, categoria, precio_actual, disponible FROM producto WHERE id_producto = :id');
        $check->execute([':id' => $idProducto]);
        $row = $check->fetch();
        if (!$row) {
            throw new ApiException(404, 'PRODUCT_NOT_FOUND', "No existe el producto #{$idProducto}.");
        }

        Response::ok([
            'id_producto' => (int) $row['id_producto'],
            'nombre' => (string) $row['nombre'],
            'categoria' => (string) $row['categoria'],
            'precio_actual' => CalculationService::formatMoney($row['precio_actual']),
            'disponible' => (bool) $row['disponible'],
        ]);
    }
}
