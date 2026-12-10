<?php

declare(strict_types=1);

namespace App\Core;

/**
 * Emisor de respuestas JSON con formato uniforme: { ok, data, error }.
 */
final class Response
{
    public static function sendCorsHeaders(): void
    {
        $origin = envValue('CORS_ALLOWED_ORIGIN', '*') ?: '*';
        header("Access-Control-Allow-Origin: {$origin}");
        header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');
        header('Access-Control-Max-Age: 86400');
    }

    public static function ok(mixed $data = null, int $statusCode = 200): never
    {
        self::sendCorsHeaders();
        http_response_code($statusCode);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode([
            'ok' => true,
            'data' => $data,
            'error' => null,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    public static function error(
        int $statusCode,
        string $code,
        string $message,
        mixed $details = null
    ): never {
        self::sendCorsHeaders();
        http_response_code($statusCode);
        header('Content-Type: application/json; charset=utf-8');

        $errorPayload = [
            'code' => $code,
            'message' => $message,
        ];
        if ($details !== null) {
            $errorPayload['details'] = $details;
        }

        echo json_encode([
            'ok' => false,
            'data' => null,
            'error' => $errorPayload,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }
}
