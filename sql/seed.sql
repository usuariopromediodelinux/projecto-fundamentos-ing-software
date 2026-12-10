-- ============================================================================
-- Datos Semilla Realistas para pedidos_comida
-- Reglas respetadas:
--  * Nunca se inserta en subtotal_linea ni pedido.total (GENERATED STORED)
--  * Nunca se escribe pedido.subtotal manualmente (calculado por triggers)
--  * Credenciales de prueba:
--      admin     / admin123     (ADMIN)
--      encargado / encargado123 (ENCARGADO)
--      cocina    / cocina123    (COCINA)
-- ============================================================================

USE pedidos_comida;

-- 1. Zonas de envio
INSERT INTO zona_envio (nombre_zona, costo_envio) VALUES
('Centro Histórico', 20.00),
('Colonia Norte', 25.00),
('Residencial Sur', 30.00),
('Zona Oriente', 35.00),
('Parque Industrial Poniente', 45.00);

-- 2. Usuarios internos (hashes bcrypt reales compatibles con password_verify)
INSERT INTO usuario (nombre, rol, username, password_hash, activo) VALUES
('Elena Ramírez (Admin)', 'ADMIN', 'admin', '$2y$12$eT/OR3P0e46bURNFYuILSOPn2JMiuL/gD9dZeu4O4S5fxvSx0OrFi', TRUE),
('Carlos Mendoza', 'ENCARGADO', 'encargado', '$2y$12$Ryksx60Aeh1U6Y9/TcAv0OquUcrTE29egD10CndF4jPGSZgVNCs7q', TRUE),
('Doña Lupita Morales', 'COCINA', 'cocina', '$2y$12$8PXzM/YVSIQHaivv1o0yBeZEtdH5UQVDUWkQZDfOtIFYQ.rmohQVS', TRUE);

-- 3. Repartidores
INSERT INTO repartidor (nombre, telefono, vehiculo, disponible) VALUES
('Miguel Ángel Torres', '5511002233', 'Moto Honda Cargo 150 Roja', TRUE),
('Sofía Herrera', '5511004455', 'Motocicleta Italika FT125 Negra', TRUE),
('Diego Vargas', '5511006677', 'Moto Yamaha YBR 125 Azul', FALSE),
('Javier Paredes', '5511008899', 'Bicicleta Eléctrica Urbana', TRUE);

-- 4. Catalogo de productos (Menu)
INSERT INTO producto (nombre, categoria, precio_actual, disponible) VALUES
('Enchiladas Suizas (4 pzas)', 'Platos Fuertes', 115.00, TRUE),
('Milanesa de Pollo con Arroz y Ensalada', 'Platos Fuertes', 125.00, TRUE),
('Chilaquiles Verdes con Pollo y Huevo', 'Platos Fuertes', 98.00, TRUE),
('Pechuga a la Plancha con Verduras', 'Platos Fuertes', 120.00, TRUE),
('Pozole Rojo Mediano', 'Platos Fuertes', 110.00, TRUE),
('Orden de Tacos Dorados de Papa (5 pzas)', 'Antojitos', 75.00, TRUE),
('Quesadillas de Queso y Flor de Calabaza (3 pzas)', 'Antojitos', 85.00, TRUE),
('Sopes de Tinga de Pollo (3 pzas)', 'Antojitos', 80.00, TRUE),
('Gordita de Chicharrón Prensado', 'Antojitos', 42.00, TRUE),
('Agua de Horchata Natural 1L', 'Bebidas', 38.00, TRUE),
('Agua de Jamaica Fresca 1L', 'Bebidas', 35.00, TRUE),
('Refresco de Vidrio 355ml', 'Bebidas', 28.00, TRUE),
('Flan Napolitano Casero', 'Postres', 45.00, TRUE),
('Arroz con Leche y Canela', 'Postres', 40.00, TRUE),
('Tamal de Mole (Temporalmente agotado)', 'Antojitos', 32.00, FALSE);

-- 5. Clientes frecuentes de WhatsApp
INSERT INTO cliente (id_zona, nombre, telefono, direccion, referencias) VALUES
(1, 'Mariana López', '5548921034', 'Av. Juárez 245, Depto 4B', 'Edificio blanco frente a farmacia, tocar timbre 4B'),
(2, 'Roberto Castillo', '5539014422', 'Calle Roble 88, Col. Norte', 'Casa portón café con árbol en la banqueta'),
(3, 'Fernanda Ríos', '5578123390', 'Blvd. Las Palmas 1204, Int. 12', 'Privada con caseta, dejar aviso para Mariana/Fer'),
(1, 'Alejandro Navarro', '5521987741', 'Calle Hidalgo 62, Local 3', 'Taller de diseño junto a la papelería'),
(4, 'Gabriela Méndez', '5564301188', 'Av. Oriente 410, Casa 9', 'Reja negra, esquina con tienda de abarrotes'),
(5, 'Luis Fernando Ortiz', '5590126650', 'Circuito Industrial 55, Bodega 2', 'Recepción puerta metálica azul');

-- 6. Pedidos de ejemplo (cubriendo todos los estados del ciclo de vida)
-- Pedido 1: PENDIENTE (recien llegado por WhatsApp)
INSERT INTO pedido (id_cliente, id_usuario, id_repartidor, fecha_hora, estado, costo_envio, notas_cocina)
VALUES (1, 2, NULL, DATE_SUB(NOW(), INTERVAL 8 MINUTE), 'PENDIENTE', 20.00, 'Sin cebolla en las enchiladas, salsa verde aparte.');

INSERT INTO detalle_pedido (id_pedido, id_producto, cantidad, precio_unitario) VALUES
(1, 1, 1, 115.00),
(1, 10, 1, 38.00),
(1, 13, 1, 45.00);
-- Subtotal trigger = 198.00, envio = 20.00, total generado = 218.00

INSERT INTO pago (id_pedido, metodo_pago, monto_recibido, cambio, estado_pago, fecha_pago)
VALUES (1, 'EFECTIVO', 300.00, 82.00, 'PENDIENTE', NULL);

-- Pedido 2: EN_PREPARACION (cocina ya lo inicio)
INSERT INTO pedido (id_cliente, id_usuario, id_repartidor, fecha_hora, estado, costo_envio, notas_cocina)
VALUES (2, 2, NULL, DATE_SUB(NOW(), INTERVAL 19 MINUTE), 'EN_PREPARACION', 25.00, 'Milanesa bien dorada y extra limón.');

INSERT INTO detalle_pedido (id_pedido, id_producto, cantidad, precio_unitario) VALUES
(2, 2, 2, 125.00),
(2, 11, 1, 35.00);
-- Subtotal trigger = 285.00, envio = 25.00, total generado = 310.00

INSERT INTO pago (id_pedido, metodo_pago, monto_recibido, cambio, estado_pago, fecha_pago)
VALUES (2, 'TRANSFERENCIA', 310.00, 0.00, 'PAGADO', DATE_SUB(NOW(), INTERVAL 18 MINUTE));

-- Pedido 3: LISTO (esperando asignacion de repartidor disponible)
INSERT INTO pedido (id_cliente, id_usuario, id_repartidor, fecha_hora, estado, costo_envio, notas_cocina)
VALUES (3, 2, NULL, DATE_SUB(NOW(), INTERVAL 28 MINUTE), 'LISTO', 30.00, 'Cubiertos desechables y servilletas extra.');

INSERT INTO detalle_pedido (id_pedido, id_producto, cantidad, precio_unitario) VALUES
(3, 3, 2, 98.00),
(3, 6, 1, 75.00),
(3, 12, 2, 28.00);
-- Subtotal trigger = 327.00, envio = 30.00, total generado = 357.00

INSERT INTO pago (id_pedido, metodo_pago, monto_recibido, cambio, estado_pago, fecha_pago)
VALUES (3, 'EFECTIVO', 500.00, 143.00, 'PENDIENTE', NULL);

-- Pedido 4: EN_CAMINO (repartidor Diego Vargas id=3 en ruta)
INSERT INTO pedido (id_cliente, id_usuario, id_repartidor, fecha_hora, estado, costo_envio, notas_cocina)
VALUES (4, 2, 3, DATE_SUB(NOW(), INTERVAL 42 MINUTE), 'EN_CAMINO', 20.00, 'Pozole con rábanos y orégano aparte.');

INSERT INTO detalle_pedido (id_pedido, id_producto, cantidad, precio_unitario) VALUES
(4, 5, 2, 110.00),
(4, 10, 1, 38.00);
-- Subtotal trigger = 258.00, envio = 20.00, total generado = 278.00

INSERT INTO pago (id_pedido, metodo_pago, monto_recibido, cambio, estado_pago, fecha_pago)
VALUES (4, 'EFECTIVO', 300.00, 22.00, 'PENDIENTE', NULL);

-- Pedido 5: ENTREGADO hoy (venta cerrada)
INSERT INTO pedido (id_cliente, id_usuario, id_repartidor, fecha_hora, estado, costo_envio, notas_cocina)
VALUES (5, 2, 1, DATE_SUB(NOW(), INTERVAL 2 HOUR), 'ENTREGADO', 35.00, 'Sin crema en los sopes.');

INSERT INTO detalle_pedido (id_pedido, id_producto, cantidad, precio_unitario) VALUES
(5, 8, 2, 80.00),
(5, 7, 1, 85.00),
(5, 11, 1, 35.00),
(5, 14, 1, 40.00);
-- Subtotal trigger = 320.00, envio = 35.00, total generado = 355.00

INSERT INTO pago (id_pedido, metodo_pago, monto_recibido, cambio, estado_pago, fecha_pago)
VALUES (5, 'EFECTIVO', 400.00, 45.00, 'PAGADO', DATE_SUB(NOW(), INTERVAL 75 MINUTE));

-- Pedido 6: ENTREGADO hoy (venta cerrada con tarjeta)
INSERT INTO pedido (id_cliente, id_usuario, id_repartidor, fecha_hora, estado, costo_envio, notas_cocina)
VALUES (6, 1, 2, DATE_SUB(NOW(), INTERVAL 3 HOUR), 'ENTREGADO', 45.00, 'Entregar en recepción de bodega.');

INSERT INTO detalle_pedido (id_pedido, id_producto, cantidad, precio_unitario) VALUES
(6, 4, 2, 120.00),
(6, 12, 2, 28.00),
(6, 13, 2, 45.00);
-- Subtotal trigger = 386.00, envio = 45.00, total generado = 431.00

INSERT INTO pago (id_pedido, metodo_pago, monto_recibido, cambio, estado_pago, fecha_pago)
VALUES (6, 'TARJETA', 431.00, 0.00, 'PAGADO', DATE_SUB(NOW(), INTERVAL 140 MINUTE));

-- Pedido 7: ENTREGADO ayer (historial de ventas)
INSERT INTO pedido (id_cliente, id_usuario, id_repartidor, fecha_hora, estado, costo_envio, notas_cocina)
VALUES (1, 2, 1, DATE_SUB(NOW(), INTERVAL 1 DAY), 'ENTREGADO', 20.00, NULL);

INSERT INTO detalle_pedido (id_pedido, id_producto, cantidad, precio_unitario) VALUES
(7, 1, 2, 115.00),
(7, 9, 2, 42.00),
(7, 10, 1, 38.00);
-- Subtotal trigger = 352.00, envio = 20.00, total generado = 372.00

INSERT INTO pago (id_pedido, metodo_pago, monto_recibido, cambio, estado_pago, fecha_pago)
VALUES (7, 'TRANSFERENCIA', 372.00, 0.00, 'PAGADO', DATE_SUB(NOW(), INTERVAL 23 HOUR));

-- Pedido 8: CANCELADO hoy (registro historico conservado)
INSERT INTO pedido (id_cliente, id_usuario, id_repartidor, fecha_hora, estado, costo_envio, notas_cocina)
VALUES (2, 2, NULL, DATE_SUB(NOW(), INTERVAL 90 MINUTE), 'CANCELADO', 25.00, 'Cliente canceló por cambio de planes antes de cocinar.');

INSERT INTO detalle_pedido (id_pedido, id_producto, cantidad, precio_unitario) VALUES
(8, 6, 2, 75.00);
-- Subtotal trigger = 150.00, envio = 25.00, total generado = 175.00

INSERT INTO pago (id_pedido, metodo_pago, monto_recibido, cambio, estado_pago, fecha_pago)
VALUES (8, 'EFECTIVO', 0.00, 0.00, 'PENDIENTE', NULL);
