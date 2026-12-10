<?php

declare(strict_types=1);

namespace App\Core;

use RuntimeException;

/**
 * Excepción controlada para respuestas HTTP JSON estandarizadas.
 */
final class ApiException extends RuntimeException
{
    public function __construct(
        public readonly int $statusCode,
        public readonly string $errorCode,
        string $message,
        public readonly mixed $details = null
    ) {
        parent::__construct($message, $statusCode);
    }
}
