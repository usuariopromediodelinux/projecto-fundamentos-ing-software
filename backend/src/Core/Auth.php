<?php

declare(strict_types=1);

namespace App\Core;

use App\Config\Database;

/**
 * Autenticación mediante token firmado (HMAC-SHA256) y middleware RBAC.
 */
final class Auth
{
    private static function secret(): string
    {
        $secret = envValue('APP_SECRET', '');
        if ($secret === null || strlen($secret) < 16) {
            return 'pedidos-comida-fallback-secret-change-in-env';
        }
        return $secret;
    }

    private static function base64UrlEncode(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private static function base64UrlDecode(string $data): ?string
    {
        $remainder = strlen($data) % 4;
        if ($remainder > 0) {
            $data .= str_repeat('=', 4 - $remainder);
        }
        $decoded = base64_decode(strtr($data, '-_', '+/'), true);
        return $decoded === false ? null : $decoded;
    }

    /**
     * @param array<string, mixed> $user
     */
    public static function issueToken(array $user): string
    {
        $ttl = (int) (envValue('TOKEN_TTL_SECONDS', '43200') ?: '43200');
        $now = time();

        $header = self::base64UrlEncode((string) json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
        $payload = self::base64UrlEncode((string) json_encode([
            'sub' => (int) $user['id_usuario'],
            'rol' => (string) $user['rol'],
            'username' => (string) $user['username'],
            'iat' => $now,
            'exp' => $now + max(300, $ttl),
        ]));

        $signature = self::base64UrlEncode(hash_hmac('sha256', "{$header}.{$payload}", self::secret(), true));
        return "{$header}.{$payload}.{$signature}";
    }

    /**
     * @return array<string, mixed>
     */
    public static function requireAuth(Request $request): array
    {
        if ($request->user !== null) {
            return $request->user;
        }

        $token = $request->bearerToken();
        if ($token === null || $token === '') {
            throw new ApiException(401, 'UNAUTHORIZED', 'Se requiere iniciar sesión para acceder a este recurso.');
        }

        $parts = explode('.', $token);
        if (count($parts) !== 3) {
            throw new ApiException(401, 'INVALID_TOKEN', 'Token de autenticación con formato inválido.');
        }

        [$header, $payload, $signature] = $parts;
        $expectedSig = self::base64UrlEncode(hash_hmac('sha256', "{$header}.{$payload}", self::secret(), true));
        if (!hash_equals($expectedSig, $signature)) {
            throw new ApiException(401, 'INVALID_TOKEN', 'Firma del token inválida.');
        }

        $decodedPayload = self::base64UrlDecode($payload);
        if ($decodedPayload === null) {
            throw new ApiException(401, 'INVALID_TOKEN', 'No se pudo decodificar el token.');
        }

        $claims = json_decode($decodedPayload, true);
        if (!is_array($claims) || !isset($claims['sub'], $claims['exp'])) {
            throw new ApiException(401, 'INVALID_TOKEN', 'Carga útil del token incompleta.');
        }

        if ((int) $claims['exp'] < time()) {
            throw new ApiException(401, 'TOKEN_EXPIRED', 'La sesión ha expirado. Inicia sesión nuevamente.');
        }

        $pdo = Database::getConnection();
        $stmt = $pdo->prepare(
            'SELECT id_usuario, nombre, rol, username, activo
             FROM usuario
             WHERE id_usuario = :id
             LIMIT 1'
        );
        $stmt->execute([':id' => (int) $claims['sub']]);
        $user = $stmt->fetch();

        if (!$user || !(bool) $user['activo']) {
            throw new ApiException(401, 'USER_INACTIVE', 'Usuario inexistente o desactivado.');
        }

        $user['id_usuario'] = (int) $user['id_usuario'];
        $user['activo'] = (bool) $user['activo'];
        $request->user = $user;

        return $user;
    }

    /**
     * @param array<int, string> $allowedRoles
     * @return array<string, mixed>
     */
    public static function requireRoles(Request $request, array $allowedRoles): array
    {
        $user = self::requireAuth($request);
        if (!in_array($user['rol'], $allowedRoles, true)) {
            throw new ApiException(
                403,
                'FORBIDDEN',
                sprintf('Tu rol (%s) no tiene permisos para realizar esta acción.', $user['rol'])
            );
        }
        return $user;
    }
}
