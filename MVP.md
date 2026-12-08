# Formato MVP · Mini Tienda

## 1. Problema
Vender por WhatsApp, Instagram o TikTok obliga a coordinar fotos, precio y pago a mano, y se pierden ventas.

## 2. Usuario objetivo
Emprendedores y vendedores independientes (joyería artesanal, comida, accesorios) con 1 a 20 productos y sin sitio web.

## 3. Propuesta de valor
De una foto a un link de venta con botón de pago en 2 minutos, con un panel que muestra cuánto vendiste hoy.

## 4. Alcance del MVP
| Incluido | Fuera del MVP (versión 2) |
|---|---|
| Crear producto (foto, nombre, precio, categoría, descripción) | Carrito con varios productos |
| Tienda pública y link por producto | Inventario y envíos |
| Pago con Mercado Pago (Checkout Pro) | Cuentas de comprador |
| Panel: Inicio, Productos, Pagos, Ventas | Cupones y descuentos |
| Webhook firmado y estado del pedido | Varios administradores |
| Suscripción mensual opcional | Reportes avanzados |
| Compartir por WhatsApp y copiar link | Dominio propio por tienda |

## 5. Flujos
- **Vendedor:** entra a `/admin` → sube foto, precio y nombre → comparte el link → ve la venta en Inicio y Ventas.
- **Comprador:** abre el link → ve la tarjeta de venta → "Pagar con Mercado Pago" → paga → vuelve a la tienda.

## 6. Pantallas
Inicio · Productos · Pagos · Ventas (panel) y Tienda · Producto · Resultado (clientes).

## 7. Arquitectura de pagos
- Los precios viven en el servidor; el navegador solo envía el id del producto.
- Checkout Pro crea una preferencia y redirige a `init_point`.
- El webhook valida la firma, consulta el pago a la API y solo marca **Pagado** si el monto coincide.

## 8. Modelo de ingreso
Comisión por venta (1% a 3%) o plan mensual sin comisión. La suscripción mensual de la propia app usa `PLAN_AMOUNT`.

## 9. Métricas
- Tiempo hasta crear el primer producto (meta: menos de 2 minutos)
- Productos compartidos y con al menos una venta
- Ventas por vendedor al mes
- Conversión de visitas a pagos (vistas vs. ventas por producto)

## 10. Riesgos
| Riesgo | Mitigación |
|---|---|
| Fraude o productos prohibidos | Términos de uso y revisión de reportes |
| Pagos sin confirmar | Activar solo por webhook verificado |
| Pérdida de datos (JSON) | Volumen persistente y respaldos; migrar a base de datos |
| Cumplimiento fiscal y de consumo | Asesoría legal local antes de cobrar |

## 11. Plan de 4 semanas
1. Semana 1: panel, productos y tienda pública (listo en este repo).
2. Semana 2: pruebas de pago y webhooks con usuarios de prueba.
3. Semana 3: piloto con 10 vendedores reales y credenciales de producción.
4. Semana 4: ajustes, base de datos y lanzamiento.

## 12. Criterio de éxito
10 vendedores activos y 50 ventas completadas en el primer mes.
