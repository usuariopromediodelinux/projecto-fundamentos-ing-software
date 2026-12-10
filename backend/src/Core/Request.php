<?php

declare(strict_types=1);

namespace App\Core;

/**
 * Representación normalizada de una solicitud HTTP entrante.
 */
final class Request
{
    public readonly string $method;
    public readonly string $path;
    /** @var array<string, mixed> */
    public readonly array $query;
    /** @var array<string, mixed> */
    public readonly array $body;
    /** @var array<string, string> */
    public array $params = [];
    /** @var array<string, mixed>|null */
    public ?array $user = null;

    public function __construct()
    {
        $this->method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

        $rawUri = $_SERVER['REQUEST_URI'] ?? '/';
        $parsedPath = parse_url($rawUri, PHP_URL_PATH);
        $path = is_string($parsedPath) ? $parsedPath : '/';

        // Permite despliegue tanto en raíz (/api/...) como en subcarpeta (.../api/...)
        $apiPos = strpos($path, '/api');
        if ($apiPos !== false) {
            $path = substr($path, $apiPos);
        }

        $path = rtrim($path, '/');
        $this->path = $path === '' ? '/' : $path;

        $this->query = $_GET;

        $rawBody = file_get_contents('php://input');
        if ($rawBody !== false && trim($rawBody) !== '') {
            $decoded = json_decode($rawBody, true);
            if (json_last_error() !== JSON_ERROR_NONE || !is_array($decoded)) {
                throw new ApiException(400, 'INVALID_JSON', 'El cuerpo de la solicitud debe ser JSON válido.');
            }
            $this->body = $decoded;
        } else {
            $this->body = [];
        }
    }

    public function header(string $name): ?string
    {
        $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
        if (isset($_SERVER[$key]) && is_string($_SERVER[$key])) {
            return $_SERVER[$key];
        }
        if (strcasecmp($name, 'Authorization') === 0) {
            if (isset($_SERVER['REDIRECT_HTTP_AUTHORIZATION'])) {
                return (string) $_SERVER['REDIRECT_HTTP_AUTHORIZATION'];
            }
            if (function_exists('apache_request_headers')) {
                $headers = apache_request_headers();
                foreach ($headers as $k => $v) {
                    if (strcasecmp((string) $k, 'Authorization') === 0) {
                        return (string) $v;
                    }
                }
            }
        }
        return null;
    }

    public function bearerToken(): ?string
    {
        $auth = $this->header('Authorization');
        if ($auth === null) {
            return null;
        }
        if (preg_match('/^\s*Bearer\s+(.+)$/i', $auth, $matches) === 1) {
            return trim($matches[1]);
        }
        return null;
    }

    public function paramInt(string $key): int
    {
        $raw = $this->params[$key] ?? null;
        if ($raw === null || !ctype_digit($raw) || (int) $raw <= 0) {
            throw new ApiException(400, 'INVALID_ID', "El parámetro '{$key}' debe ser un entero positivo.");
        }
        return (int) $raw;
    }
}
