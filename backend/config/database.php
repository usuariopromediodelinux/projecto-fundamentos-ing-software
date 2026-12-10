<?php

declare(strict_types=1);

namespace App\Config;

use PDO;
use PDOException;
use App\Core\ApiException;

/**
 * Fábrica Singleton de conexión PDO hacia MySQL / MariaDB (pedidos_comida).
 */
final class Database
{
    private static ?PDO $instance = null;

    private function __construct()
    {
    }

    public static function getConnection(): PDO
    {
        if (self::$instance instanceof PDO) {
            return self::$instance;
        }

        $host = envValue('DB_HOST', '127.0.0.1');
        $port = envValue('DB_PORT', '3306');
        $socket = envValue('DB_SOCKET', '');
        $dbName = envValue('DB_NAME', 'pedidos_comida');
        $user = envValue('DB_USER', 'root');
        $pass = envValue('DB_PASS', '');

        if ($socket !== null && $socket !== '') {
            $dsn = sprintf('mysql:unix_socket=%s;dbname=%s;charset=utf8mb4', $socket, $dbName);
        } else {
            $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', $host, $port, $dbName);
        }

        $options = [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => false,
        ];

        try {
            self::$instance = new PDO($dsn, (string) $user, (string) $pass, $options);
        } catch (PDOException $e) {
            throw new ApiException(
                500,
                'DB_CONNECTION_ERROR',
                'No fue posible conectar con la base de datos.',
                envValue('APP_DEBUG', 'false') === 'true' ? $e->getMessage() : null
            );
        }

        return self::$instance;
    }
}
