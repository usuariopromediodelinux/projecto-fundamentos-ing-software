<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Config\Database;
use App\Core\ApiException;
use App\Core\Auth;
use App\Core\Request;
use App\Core\Response;

final class AuthController
{
    public function login(Request $request): void
    {
        $username = trim((string) ($request->body['username'] ?? ''));
        $password = (string) ($request->body['password'] ?? '');

        if ($username === '' || $password === '') {
            throw new ApiException(422, 'MISSING_CREDENTIALS', 'Debes ingresar usuario y contraseña.');
        }

        $pdo = Database::getConnection();
        $stmt = $pdo->prepare(
            'SELECT id_usuario, nombre, rol, username, password_hash, activo
             FROM usuario
             WHERE username = :username
             LIMIT 1'
        );
        $stmt->execute([':username' => $username]);
        $user = $stmt->fetch();

        if (!$user || !password_verify($password, (string) $user['password_hash'])) {
            throw new ApiException(401, 'INVALID_CREDENTIALS', 'Usuario o contraseña incorrectos.');
        }

        if (!(bool) $user['activo']) {
            throw new ApiException(403, 'USER_INACTIVE', 'Esta cuenta se encuentra desactivada. Contacta al administrador.');
        }

        $publicUser = [
            'id_usuario' => (int) $user['id_usuario'],
            'nombre' => (string) $user['nombre'],
            'rol' => (string) $user['rol'],
            'username' => (string) $user['username'],
            'activo' => true,
        ];

        $token = Auth::issueToken($publicUser);

        Response::ok([
            'token' => $token,
            'usuario' => $publicUser,
        ]);
    }

    public function me(Request $request): void
    {
        $user = Auth::requireAuth($request);
        Response::ok(['usuario' => $user]);
    }

    public function logout(Request $request): void
    {
        Auth::requireAuth($request);
        Response::ok(['logged_out' => true]);
    }
}
