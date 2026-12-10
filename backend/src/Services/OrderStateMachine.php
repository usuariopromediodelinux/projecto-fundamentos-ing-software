<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\ApiException;

/**
 * Máquina de estados estricta para pedido.estado (conforme a UML-4 y RF-13).
 */
final class OrderStateMachine
{
    public const VALID_STATES = [
        'PENDIENTE',
        'EN_PREPARACION',
        'LISTO',
        'EN_CAMINO',
        'ENTREGADO',
        'CANCELADO',
    ];

    public const TERMINAL_STATES = ['ENTREGADO', 'CANCELADO'];

    /** @var array<string, array<int, string>> */
    private const TRANSITIONS = [
        'PENDIENTE' => ['EN_PREPARACION', 'CANCELADO'],
        'EN_PREPARACION' => ['LISTO', 'CANCELADO'],
        'LISTO' => ['EN_CAMINO'],
        'EN_CAMINO' => ['ENTREGADO'],
        'ENTREGADO' => [],
        'CANCELADO' => [],
    ];

    /** @var array<string, array<int, string>> */
    private const ALLOWED_ROLES_BY_TARGET = [
        'EN_PREPARACION' => ['COCINA', 'ENCARGADO', 'ADMIN'],
        'LISTO' => ['COCINA', 'ENCARGADO', 'ADMIN'],
        'EN_CAMINO' => ['ENCARGADO', 'ADMIN'],
        'ENTREGADO' => ['ENCARGADO', 'ADMIN'],
        'CANCELADO' => ['ENCARGADO', 'ADMIN'],
    ];

    public static function assertTransition(string $currentState, string $targetState, string $userRole): void
    {
        $target = strtoupper(trim($targetState));

        if (!in_array($target, self::VALID_STATES, true)) {
            throw new ApiException(422, 'INVALID_STATUS', "Estado de pedido desconocido: {$targetState}");
        }

        if (in_array($currentState, self::TERMINAL_STATES, true)) {
            throw new ApiException(
                409,
                'TERMINAL_STATE',
                sprintf('El pedido se encuentra en estado terminal (%s) y no puede modificarse.', $currentState)
            );
        }

        $allowedTargets = self::TRANSITIONS[$currentState] ?? [];
        if (!in_array($target, $allowedTargets, true)) {
            throw new ApiException(
                409,
                'ILLEGAL_STATE_TRANSITION',
                sprintf(
                    'Transición ilegal de %s hacia %s. Permitidas desde %s: %s.',
                    $currentState,
                    $target,
                    $currentState,
                    $allowedTargets === [] ? 'ninguna' : implode(', ', $allowedTargets)
                )
            );
        }

        $allowedRoles = self::ALLOWED_ROLES_BY_TARGET[$target] ?? [];
        if (!in_array($userRole, $allowedRoles, true)) {
            throw new ApiException(
                403,
                'FORBIDDEN_STATE_TRANSITION',
                sprintf('El rol %s no tiene autorización para pasar un pedido a %s.', $userRole, $target)
            );
        }
    }
}
