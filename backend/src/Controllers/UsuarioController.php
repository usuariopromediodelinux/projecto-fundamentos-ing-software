<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Config\Database;
use App\Core\ApiException;
use App\Core\Auth;
use App\Core\Request;
use App\Core\Response;

final class UsuarioController
{
    private const VALID_ROLES = ['ENCARGADO', 'COCINA', 'ADMIN'];

    public function index(Request $request): void
    {
        Auth::requireRoles($request, ['ADMIN']);
        $pdo = Database::getConnection();

        $stmt = $pdo->query(
            'SELECT id_usuario, nombre, rol, username, activo
             FROM usuario
             ORDER BY activo DESC, rol ASC, nombre ASC'
        );

        $rows = array_map(static fn (array $u): array => [
            'id_usuario' => (int) $u['id_usuario'],
            'nombre' => (string) $u['nombre'],
            'rol' => (string) $u['rol'],
            'username' => (string) $u['username'],
            'activo' => (bool) $u['activo'],
        ], $stmt->fetchAll());

        Response::ok($rows);
    }

    public function store(Request $request): void
    {
        Auth::requireRoles($request, ['ADMIN']);

        $nombre = trim((string) ($request->body['nombre'] ?? ''));
        $rol = strtoupper(trim((string) ($request->body['rol'] ?? '')));
        $username = trim((string) ($request->body['username'] ?? ''));
        $password = (string) ($request->body['password'] ?? '');

        if ($nombre === '' || mb_strlen($nombre) > 120) {
            throw new ApiException(422, 'INVALID_NAME', 'El nombre del usuario es obligatorio.');
        }
        if (!in_array($rol, self::VALID_ROLES, true)) {
            throw new ApiException(422, 'INVALID_ROLE', 'Rol inválido. Permitidos: ENCARGADO, COCINA, ADMIN.');
        }
        if ($username === '' || mb_strlen($username) > 60 || preg_match('/^[a-zA-Z0-9._-]+$/', $username) !== 1) {
            throw new ApiException(422, 'INVALID_USERNAME', 'El username solo puede contener letras, números, punto, guion y guion bajo.');
        }
        if (strlen($password) < 6) {
            throw new ApiException(422, 'WEAK_PASSWORD', 'La contraseña debe tener al menos 6 caracteres.');
        }

        $hash = password_hash($password, PASSWORD_BCRYPT);
        $pdo = Database::getConnection();
        $stmt = $pdo->prepare(
            'INSERT INTO usuario (nombre, rol, username, password_hash, activo)
             VALUES (:nombre, :rol, :username, :password_hash, 1)'
        );
        $stmt->execute([
            ':nombre' => $nombre,
            ':rol' => $rol,
            ':username' => $username,
            ':password_hash' => $hash,
        ]);

        Response::ok([
            'id_usuario' => (int) $pdo->lastInsertId(),
            'nombre' => $nombre,
            'rol' => $rol,
            'username' => $username,
            'activo' => true,
        ], 201);
    }

    public function toggleActive(Request $request): void
    {
        $currentUser = Auth::requireRoles($request, ['ADMIN']);
        $idUsuario = $request->paramInt('id');

        if (!array_key_exists('activo', $request->body)) {
            throw new ApiException(422, 'MISSING_FIELD', "El campo 'activo' es obligatorio.");
        }
        $activo = (bool) $request->body['activo'];

        if ($idUsuario === (int) $currentUser['id_usuario'] && !$activo) {
            throw new ApiException(409, 'CANNOT_DEACTIVATE_SELF', 'No puedes desactivar tu propia cuenta de administrador activa.');
        }

        $pdo = Database::getConnection();
        $stmt = $pdo->prepare('UPDATE usuario SET activo = :activo WHERE id_usuario = :id');
        $stmt->execute([':activo' => $activo ? 1 : 0, ':id' => $idUsuario]);

        $fetch = $pdo->prepare('SELECT id_usuario, nombre, rol, username, activo FROM usuario WHERE id_usuario = :id');
        $fetch->execute([':id' => $idUsuario]);
        $row = $fetch->fetch();
        if (!$row) {
            throw new ApiException(404, 'USER_NOT_FOUND', "No existe el usuario #{$idUsuario}.");
        }

        Response::ok([
            'id_usuario' => (int) $row['id_usuario'],
            'nombre' => (string) $row['nombre'],
            'rol' => (string) $row['rol'],
            'username' => (string) $row['username'],
            'activo' => (bool) $row['activo'],
        ]);
    }
}
