<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\ApiException;
use App\Core\Auth;
use App\Core\Request;
use App\Core\Response;
use App\Services\OrderService;

final class PedidoController
{
    public function kpis(Request $request): void
    {
        Auth::requireAuth($request);
        $service = new OrderService();
        Response::ok($service->getKpis());
    }

    public function index(Request $request): void
    {
        Auth::requireAuth($request);
        $service = new OrderService();
        Response::ok($service->listOrders($request->query));
    }

    public function show(Request $request): void
    {
        Auth::requireAuth($request);
        $idPedido = $request->paramInt('id');
        $service = new OrderService();
        Response::ok($service->getOrderById($idPedido));
    }

    public function store(Request $request): void
    {
        $user = Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);
        $service = new OrderService();
        $order = $service->createOrder($request->body, (int) $user['id_usuario']);
        Response::ok($order, 201);
    }

    public function changeStatus(Request $request): void
    {
        $user = Auth::requireAuth($request);
        $idPedido = $request->paramInt('id');
        $estado = (string) ($request->body['estado'] ?? '');

        if (trim($estado) === '') {
            throw new ApiException(422, 'MISSING_STATUS', "El campo 'estado' es obligatorio.");
        }

        $service = new OrderService();
        $order = $service->changeStatus($idPedido, $estado, (string) $user['rol']);
        Response::ok($order);
    }

    public function assignDriver(Request $request): void
    {
        $user = Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);
        $idPedido = $request->paramInt('id');

        $idRepartidor = isset($request->body['id_repartidor']) && is_numeric($request->body['id_repartidor'])
            ? (int) $request->body['id_repartidor']
            : 0;
        $markUnavailable = array_key_exists('marcar_ocupado', $request->body)
            ? (bool) $request->body['marcar_ocupado']
            : true;

        $service = new OrderService();
        $order = $service->assignDriver($idPedido, $idRepartidor, (string) $user['rol'], $markUnavailable);
        Response::ok($order);
    }

    public function confirmDelivery(Request $request): void
    {
        $user = Auth::requireRoles($request, ['ENCARGADO', 'ADMIN']);
        $idPedido = $request->paramInt('id');

        $service = new OrderService();
        $order = $service->confirmDelivery($idPedido, $request->body, (string) $user['rol']);
        Response::ok($order);
    }
}
