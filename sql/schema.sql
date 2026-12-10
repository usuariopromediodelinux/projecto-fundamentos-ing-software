-- ============================================================================
-- Esquema de Base de Datos: pedidos_comida
-- Motor: MySQL 8+ / MariaDB 10.4+ (InnoDB, utf8mb4_unicode_ci)
-- Contrato exacto: 8 tablas + 3 disparadores (triggers) + 2 columnas generadas
-- ============================================================================

CREATE DATABASE IF NOT EXISTS pedidos_comida
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE pedidos_comida;

-- 1. Zonas y tarifas de envio
CREATE TABLE zona_envio (
    id_zona INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nombre_zona VARCHAR(100) NOT NULL UNIQUE,
    costo_envio DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    CONSTRAINT chk_zona_costo CHECK (costo_envio >= 0.00)
) ENGINE=InnoDB;

-- 2. Clientes (busqueda rapida por WhatsApp)
CREATE TABLE cliente (
    id_cliente INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    id_zona INT UNSIGNED NOT NULL,
    nombre VARCHAR(120) NOT NULL,
    telefono VARCHAR(20) NOT NULL UNIQUE,
    direccion VARCHAR(255) NOT NULL,
    referencias VARCHAR(255) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_cliente_zona
        FOREIGN KEY (id_zona) REFERENCES zona_envio(id_zona)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 3. Usuarios internos del sistema
CREATE TABLE usuario (
    id_usuario INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL,
    rol ENUM('ENCARGADO', 'COCINA', 'ADMIN') NOT NULL,
    username VARCHAR(60) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB;

-- 4. Repartidores
CREATE TABLE repartidor (
    id_repartidor INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL,
    telefono VARCHAR(20) NOT NULL UNIQUE,
    vehiculo VARCHAR(80) NULL,
    disponible BOOLEAN NOT NULL DEFAULT TRUE,
    INDEX idx_repartidor_disponible (disponible)
) ENGINE=InnoDB;

-- 5. Catalogo de productos (menu)
CREATE TABLE producto (
    id_producto INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL,
    categoria VARCHAR(80) NOT NULL,
    precio_actual DECIMAL(10, 2) NOT NULL,
    disponible BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT chk_producto_precio CHECK (precio_actual >= 0.00),
    INDEX idx_producto_menu (disponible, categoria)
) ENGINE=InnoDB;

-- 6. Pedidos (encabezado de venta)
CREATE TABLE pedido (
    id_pedido INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    id_cliente INT UNSIGNED NOT NULL,
    id_usuario INT UNSIGNED NOT NULL,
    id_repartidor INT UNSIGNED NULL,
    fecha_hora DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    estado ENUM(
        'PENDIENTE',
        'EN_PREPARACION',
        'LISTO',
        'EN_CAMINO',
        'ENTREGADO',
        'CANCELADO'
    ) NOT NULL DEFAULT 'PENDIENTE',
    subtotal DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    costo_envio DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    total DECIMAL(10, 2) GENERATED ALWAYS AS (subtotal + costo_envio) STORED,
    notas_cocina TEXT NULL,
    CONSTRAINT chk_pedido_montos CHECK (subtotal >= 0.00 AND costo_envio >= 0.00),
    CONSTRAINT fk_pedido_cliente
        FOREIGN KEY (id_cliente) REFERENCES cliente(id_cliente)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT fk_pedido_usuario
        FOREIGN KEY (id_usuario) REFERENCES usuario(id_usuario)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT fk_pedido_repartidor
        FOREIGN KEY (id_repartidor) REFERENCES repartidor(id_repartidor)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    INDEX idx_pedido_cocina (estado, fecha_hora),
    INDEX idx_pedido_fecha (fecha_hora)
) ENGINE=InnoDB;

-- 7. Detalle del pedido (lineas con precio congelado)
CREATE TABLE detalle_pedido (
    id_detalle INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    id_pedido INT UNSIGNED NOT NULL,
    id_producto INT UNSIGNED NOT NULL,
    cantidad INT UNSIGNED NOT NULL,
    precio_unitario DECIMAL(10, 2) NOT NULL,
    subtotal_linea DECIMAL(10, 2) GENERATED ALWAYS AS (cantidad * precio_unitario) STORED,
    CONSTRAINT chk_detalle_valores CHECK (cantidad > 0 AND precio_unitario >= 0.00),
    CONSTRAINT fk_detalle_pedido
        FOREIGN KEY (id_pedido) REFERENCES pedido(id_pedido)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT fk_detalle_producto
        FOREIGN KEY (id_producto) REFERENCES producto(id_producto)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    INDEX idx_detalle_pedido (id_pedido)
) ENGINE=InnoDB;

-- 8. Pagos
CREATE TABLE pago (
    id_pago INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    id_pedido INT UNSIGNED NOT NULL,
    metodo_pago ENUM('EFECTIVO', 'TRANSFERENCIA', 'TARJETA') NOT NULL,
    monto_recibido DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    cambio DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    estado_pago ENUM('PENDIENTE', 'PAGADO', 'REEMBOLSADO') NOT NULL DEFAULT 'PENDIENTE',
    fecha_pago DATETIME NULL,
    CONSTRAINT chk_pago_montos CHECK (monto_recibido >= 0.00 AND cambio >= 0.00),
    CONSTRAINT fk_pago_pedido
        FOREIGN KEY (id_pedido) REFERENCES pedido(id_pedido)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    INDEX idx_pago_pedido (id_pedido)
) ENGINE=InnoDB;

-- ============================================================================
-- Disparadores (Triggers) para mantener pedido.subtotal automaticamente
-- ============================================================================

DELIMITER $$

CREATE TRIGGER trg_detalle_after_insert
AFTER INSERT ON detalle_pedido
FOR EACH ROW
BEGIN
    UPDATE pedido
    SET subtotal = (
        SELECT COALESCE(SUM(subtotal_linea), 0.00)
        FROM detalle_pedido
        WHERE id_pedido = NEW.id_pedido
    )
    WHERE id_pedido = NEW.id_pedido;
END$$

CREATE TRIGGER trg_detalle_after_update
AFTER UPDATE ON detalle_pedido
FOR EACH ROW
BEGIN
    UPDATE pedido
    SET subtotal = (
        SELECT COALESCE(SUM(subtotal_linea), 0.00)
        FROM detalle_pedido
        WHERE id_pedido = NEW.id_pedido
    )
    WHERE id_pedido = NEW.id_pedido;
END$$

CREATE TRIGGER trg_detalle_after_delete
AFTER DELETE ON detalle_pedido
FOR EACH ROW
BEGIN
    UPDATE pedido
    SET subtotal = (
        SELECT COALESCE(SUM(subtotal_linea), 0.00)
        FROM detalle_pedido
        WHERE id_pedido = OLD.id_pedido
    )
    WHERE id_pedido = OLD.id_pedido;
END$$

DELIMITER ;
