<?php

declare(strict_types=1);

namespace App\Core;

/**
 * Enrutador minimalista para API REST con soporte de parámetros dinámicos {id}.
 */
final class Router
{
    /** @var array<int, array{method: string, pattern: string, regex: string, paramNames: array<int, string>, handler: callable}> */
    private array $routes = [];

    public function add(string $method, string $pattern, callable $handler): void
    {
        $normalized = rtrim($pattern, '/');
        $normalized = $normalized === '' ? '/' : $normalized;

        $paramNames = [];
        $regex = preg_replace_callback('/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/', static function (array $m) use (&$paramNames): string {
            $paramNames[] = $m[1];
            return '([^/]+)';
        }, $normalized);

        $this->routes[] = [
            'method' => strtoupper($method),
            'pattern' => $normalized,
            'regex' => '#^' . $regex . '$#',
            'paramNames' => $paramNames,
            'handler' => $handler,
        ];
    }

    public function dispatch(Request $request): void
    {
        $pathMatched = false;

        foreach ($this->routes as $route) {
            if (preg_match($route['regex'], $request->path, $matches) === 1) {
                $pathMatched = true;
                if ($route['method'] !== $request->method) {
                    continue;
                }

                $params = [];
                foreach ($route['paramNames'] as $idx => $name) {
                    $params[$name] = urldecode($matches[$idx + 1]);
                }
                $request->params = $params;

                ($route['handler'])($request);
                return;
            }
        }

        if ($pathMatched) {
            throw new ApiException(405, 'METHOD_NOT_ALLOWED', 'Método HTTP no permitido para esta ruta.');
        }

        throw new ApiException(404, 'ROUTE_NOT_FOUND', "Ruta no encontrada: {$request->path}");
    }
}
