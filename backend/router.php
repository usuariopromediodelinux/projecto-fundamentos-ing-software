<?php

declare(strict_types=1);

/**
 * Enrutador para el servidor embebido de PHP:
 *   php -d extension=pdo_mysql -S 127.0.0.1:8080 -t frontend backend/router.php
 *
 * Sirve /api/* a través del front-controller REST y el resto desde frontend/.
 */

$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

if (str_starts_with($uriPath, '/api/') || $uriPath === '/api') {
    require __DIR__ . '/api/index.php';
    return true;
}

$frontendRoot = realpath(dirname(__DIR__) . '/frontend');
if ($frontendRoot === false) {
    http_response_code(500);
    echo 'Directorio frontend no encontrado.';
    return true;
}

$requestedFile = realpath($frontendRoot . $uriPath);
if ($requestedFile !== false && str_starts_with($requestedFile, $frontendRoot) && is_file($requestedFile)) {
    return false; // Permite al servidor embebido servir CSS/JS/imágenes con su MIME type
}

// Fallback SPA: servir frontend/index.html
header('Content-Type: text/html; charset=utf-8');
readfile($frontendRoot . '/index.html');
return true;
