<?php

declare(strict_types=1);

require_once dirname(__DIR__) . '/config/bootstrap.php';

use App\Controllers\AuthController;
use App\Controllers\ClienteController;
use App\Controllers\PedidoController;
use App\Controllers\ProductoController;
use App\Controllers\RepartidorController;
use App\Controllers\ReporteController;
use App\Controllers\UsuarioController;
use App\Controllers\ZonaController;
use App\Core\ApiException;
use App\Core\Request;
use App\Core\Response;
use App\Core\Router;

// Responder preflight CORS inmediatamente
if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    Response::sendCorsHeaders();
    http_response_code(204);
    exit;
}

try {
    $request = new Request();
    $router = new Router();

    // Salud del servicio
    $router->add('GET', '/api/health', static function (): void {
        Response::ok(['status' => 'healthy', 'service' => 'pedidos_comida-api', 'timestamp' => date(DATE_ATOM)]);
    });

    // Autenticación
    $authCtrl = new AuthController();
    $router->add('POST', '/api/auth/login', [$authCtrl, 'login']);
    $router->add('GET', '/api/auth/me', [$authCtrl, 'me']);
    $router->add('POST', '/api/auth/logout', [$authCtrl, 'logout']);

    // KPIs y Pedidos (I_Pedidos)
    $pedidoCtrl = new PedidoController();
    $router->add('GET', '/api/kpis', [$pedidoCtrl, 'kpis']);
    $router->add('GET', '/api/pedidos', [$pedidoCtrl, 'index']);
    $router->add('POST', '/api/pedidos', [$pedidoCtrl, 'store']);
    $router->add('GET', '/api/pedidos/{id}', [$pedidoCtrl, 'show']);
    $router->add('PATCH', '/api/pedidos/{id}/estado', [$pedidoCtrl, 'changeStatus']);
    $router->add('PATCH', '/api/pedidos/{id}/asignar-repartidor', [$pedidoCtrl, 'assignDriver']);
    $router->add('PATCH', '/api/pedidos/{id}/entregar', [$pedidoCtrl, 'confirmDelivery']);

    // Clientes (I_Catalogo)
    $clienteCtrl = new ClienteController();
    $router->add('GET', '/api/clientes', [$clienteCtrl, 'index']);
    $router->add('POST', '/api/clientes', [$clienteCtrl, 'store']);
    $router->add('GET', '/api/clientes/{id}', [$clienteCtrl, 'show']);
    $router->add('PUT', '/api/clientes/{id}', [$clienteCtrl, 'update']);

    // Productos / Menú (I_Catalogo)
    $productoCtrl = new ProductoController();
    $router->add('GET', '/api/productos', [$productoCtrl, 'index']);
    $router->add('POST', '/api/productos', [$productoCtrl, 'store']);
    $router->add('PUT', '/api/productos/{id}', [$productoCtrl, 'update']);
    $router->add('PATCH', '/api/productos/{id}/disponibilidad', [$productoCtrl, 'toggleAvailability']);

    // Zonas de envío (I_Catalogo)
    $zonaCtrl = new ZonaController();
    $router->add('GET', '/api/zonas', [$zonaCtrl, 'index']);
    $router->add('POST', '/api/zonas', [$zonaCtrl, 'store']);
    $router->add('PUT', '/api/zonas/{id}', [$zonaCtrl, 'update']);
    $router->add('DELETE', '/api/zonas/{id}', [$zonaCtrl, 'destroy']);

    // Repartidores
    $repartidorCtrl = new RepartidorController();
    $router->add('GET', '/api/repartidores', [$repartidorCtrl, 'index']);
    $router->add('POST', '/api/repartidores', [$repartidorCtrl, 'store']);
    $router->add('PUT', '/api/repartidores/{id}', [$repartidorCtrl, 'update']);
    $router->add('PATCH', '/api/repartidores/{id}/disponibilidad', [$repartidorCtrl, 'toggleAvailability']);

    // Usuarios internos (solo ADMIN)
    $usuarioCtrl = new UsuarioController();
    $router->add('GET', '/api/usuarios', [$usuarioCtrl, 'index']);
    $router->add('POST', '/api/usuarios', [$usuarioCtrl, 'store']);
    $router->add('PATCH', '/api/usuarios/{id}/estado', [$usuarioCtrl, 'toggleActive']);

    // Reportes e Historial (I_Reportes)
    $reporteCtrl = new ReporteController();
    $router->add('GET', '/api/reportes/resumen', [$reporteCtrl, 'resumen']);
    $router->add('GET', '/api/reportes/exportar-csv', [$reporteCtrl, 'exportarCsv']);

    $router->dispatch($request);
} catch (ApiException $e) {
    Response::error($e->statusCode, $e->errorCode, $e->getMessage(), $e->details);
} catch (PDOException $e) {
    $driverCode = isset($e->errorInfo[1]) ? (int) $e->errorInfo[1] : 0;
    if ($driverCode === 1062) {
        Response::error(409, 'DUPLICATE_ENTRY', 'Ya existe un registro con ese dato único (teléfono, nombre de zona o usuario).');
    }
    if ($driverCode === 1451) {
        Response::error(409, 'REFERENTIAL_INTEGRITY', 'No se puede eliminar este registro porque tiene información histórica asociada (ON DELETE RESTRICT).');
    }
    if ($driverCode === 3819 || $driverCode === 4025) {
        Response::error(422, 'CHECK_CONSTRAINT_FAILED', 'Los valores numéricos enviados no cumplen las reglas de integridad de la base de datos.');
    }

    $debug = envValue('APP_DEBUG', 'false') === 'true' ? $e->getMessage() : null;
    Response::error(500, 'DATABASE_ERROR', 'Error interno al procesar la operación en base de datos.', $debug);
} catch (Throwable $e) {
    $debug = envValue('APP_DEBUG', 'false') === 'true' ? $e->getMessage() : null;
    Response::error(500, 'INTERNAL_SERVER_ERROR', 'Error interno inesperado en el servidor.', $debug);
}
