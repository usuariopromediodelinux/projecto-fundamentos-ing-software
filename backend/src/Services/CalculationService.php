<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\ApiException;

/**
 * Motor de Cálculo (UML-5): normalización monetaria, cambio en efectivo y validación de pagos.
 */
final class CalculationService
{
    public const VALID_PAYMENT_METHODS = ['EFECTIVO', 'TRANSFERENCIA', 'TARJETA'];
    public const VALID_PAYMENT_STATUSES = ['PENDIENTE', 'PAGADO', 'REEMBOLSADO'];

    public static function formatMoney(float|int|string $amount): string
    {
        return number_format((float) $amount, 2, '.', '');
    }

    public static function toCents(float|int|string $amount): int
    {
        return (int) round(((float) $amount) * 100);
    }

    public static function fromCents(int $cents): string
    {
        return number_format($cents / 100, 2, '.', '');
    }

    /**
     * Calcula y valida el pago inicial al crear un pedido.
     *
     * @return array{metodo_pago: string, monto_recibido: string, cambio: string, estado_pago: string, fecha_pago: ?string}
     */
    public static function prepareInitialPayment(
        string $metodoPago,
        mixed $montoRecibidoRaw,
        ?string $estadoPagoRaw,
        string $orderTotal
    ): array {
        $metodo = strtoupper(trim($metodoPago));
        if (!in_array($metodo, self::VALID_PAYMENT_METHODS, true)) {
            throw new ApiException(
                422,
                'INVALID_PAYMENT_METHOD',
                'Método de pago inválido. Valores permitidos: EFECTIVO, TRANSFERENCIA, TARJETA.'
            );
        }

        $estado = $estadoPagoRaw !== null && trim($estadoPagoRaw) !== ''
            ? strtoupper(trim($estadoPagoRaw))
            : 'PENDIENTE';

        if (!in_array($estado, ['PENDIENTE', 'PAGADO'], true)) {
            throw new ApiException(
                422,
                'INVALID_PAYMENT_STATUS',
                'El estado inicial del pago debe ser PENDIENTE o PAGADO.'
            );
        }

        $totalCents = self::toCents($orderTotal);
        $recibidoCents = 0;

        if ($montoRecibidoRaw !== null && $montoRecibidoRaw !== '') {
            if (!is_numeric($montoRecibidoRaw) || (float) $montoRecibidoRaw < 0) {
                throw new ApiException(422, 'INVALID_AMOUNT', 'El monto recibido debe ser un número mayor o igual a 0.');
            }
            $recibidoCents = self::toCents((float) $montoRecibidoRaw);
        }

        if ($metodo === 'EFECTIVO') {
            // Si el cliente indicó con qué billete pagará (monto_recibido > 0), debe cubrir el total
            if ($recibidoCents > 0 && $recibidoCents < $totalCents) {
                throw new ApiException(
                    422,
                    'INSUFFICIENT_CASH',
                    sprintf(
                        'El monto en efectivo ($%s) es menor al total del pedido ($%s).',
                        self::fromCents($recibidoCents),
                        self::fromCents($totalCents)
                    )
                );
            }
            if ($estado === 'PAGADO' && $recibidoCents === 0) {
                $recibidoCents = $totalCents;
            }
            $cambioCents = $recibidoCents > 0 ? ($recibidoCents - $totalCents) : 0;
        } else {
            // Transferencia o Tarjeta: no existe cambio en efectivo
            if ($estado === 'PAGADO' && $recibidoCents === 0) {
                $recibidoCents = $totalCents;
            }
            $cambioCents = 0;
        }

        return [
            'metodo_pago' => $metodo,
            'monto_recibido' => self::fromCents($recibidoCents),
            'cambio' => self::fromCents($cambioCents),
            'estado_pago' => $estado,
            'fecha_pago' => $estado === 'PAGADO' ? date('Y-m-d H:i:s') : null,
        ];
    }

    /**
     * Calcula y valida la liquidación definitiva del pago al confirmar la entrega.
     *
     * @return array{metodo_pago: string, monto_recibido: string, cambio: string, estado_pago: string, fecha_pago: string}
     */
    public static function prepareDeliverySettlement(
        string $metodoPago,
        mixed $montoRecibidoRaw,
        string $orderTotal,
        ?string $existingFechaPago
    ): array {
        $metodo = strtoupper(trim($metodoPago));
        if (!in_array($metodo, self::VALID_PAYMENT_METHODS, true)) {
            throw new ApiException(
                422,
                'INVALID_PAYMENT_METHOD',
                'Método de pago inválido. Valores permitidos: EFECTIVO, TRANSFERENCIA, TARJETA.'
            );
        }

        $totalCents = self::toCents($orderTotal);

        if ($montoRecibidoRaw === null || $montoRecibidoRaw === '' || (float) $montoRecibidoRaw === 0.0) {
            $recibidoCents = $totalCents;
        } else {
            if (!is_numeric($montoRecibidoRaw) || (float) $montoRecibidoRaw < 0) {
                throw new ApiException(422, 'INVALID_AMOUNT', 'El monto recibido debe ser un número válido.');
            }
            $recibidoCents = self::toCents((float) $montoRecibidoRaw);
        }

        if ($metodo === 'EFECTIVO') {
            if ($recibidoCents < $totalCents) {
                throw new ApiException(
                    422,
                    'INSUFFICIENT_CASH',
                    sprintf(
                        'El efectivo cobrado ($%s) no cubre el total del pedido ($%s).',
                        self::fromCents($recibidoCents),
                        self::fromCents($totalCents)
                    )
                );
            }
            $cambioCents = $recibidoCents - $totalCents;
        } else {
            $recibidoCents = $totalCents;
            $cambioCents = 0;
        }

        return [
            'metodo_pago' => $metodo,
            'monto_recibido' => self::fromCents($recibidoCents),
            'cambio' => self::fromCents($cambioCents),
            'estado_pago' => 'PAGADO',
            'fecha_pago' => $existingFechaPago ?: date('Y-m-d H:i:s'),
        ];
    }
}
