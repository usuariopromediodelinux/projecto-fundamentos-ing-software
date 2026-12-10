<?php

declare(strict_types=1);

require_once __DIR__ . '/env.php';

$backendRoot = dirname(__DIR__);
loadEnvFile($backendRoot . '/.env');

$timezone = envValue('APP_TIMEZONE', 'America/Mexico_City') ?: 'America/Mexico_City';
date_default_timezone_set($timezone);

spl_autoload_register(static function (string $class) use ($backendRoot): void {
    $prefix = 'App\\';
    if (!str_starts_with($class, $prefix)) {
        return;
    }

    $relative = substr($class, strlen($prefix));

    if ($relative === 'Config\\Database') {
        require_once $backendRoot . '/config/database.php';
        return;
    }

    $file = $backendRoot . '/src/' . str_replace('\\', '/', $relative) . '.php';
    if (is_file($file)) {
        require_once $file;
    }
});
