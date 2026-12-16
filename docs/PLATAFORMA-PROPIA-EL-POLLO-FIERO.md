# Plataforma propia — El Pollo Fiero

## Objetivo
Desarrollar un sistema POS/PWA independiente para El Pollo Fiero. Kizo se conserva como referencia y respaldo; esta plataforma no dependerá de autorizaciones, firmas ni despliegues del proyecto upstream.

## Principios
- Aplicación web instalable (PWA), usable desde tablet Android, teléfono y Windows.
- Interfaz en español y adaptada a pantalla táctil.
- Backend y base de datos propios; persistencia en servidor.
- Seguridad de producción: autenticación, roles, sesiones seguras, validación de entradas, copias de seguridad y registro de auditoría.
- No publicar ni procesar ventas reales hasta completar pruebas funcionales y de recuperación.
- No integrar SII en la primera etapa.

## Módulos requeridos
1. Ventas/POS: caja, pedidos presenciales, retiro y delivery; pagos efectivo, tarjeta y transferencia; impresión de comprobantes.
2. Menú: productos, categorías, precios, disponibilidad y colaciones con selección de agregados.
3. Inventario: insumos, unidades, compras, ajustes, mermas, lotes, vencimientos, proveedores y alertas.
4. Recetas: cantidades configurables por producto; descuento de insumos al confirmar el pago, con reversas controladas ante anulaciones/reembolsos.
5. Compras: proveedores, órdenes de compra, recepción y registro de facturas.
6. Personal: cinco trabajadores, usuarios, roles, turnos y apertura/cierre de caja.
7. Reportes: ventas por día/producto/medio de pago, costos, movimientos de inventario y mermas.
8. Configuración: datos del negocio, impresora, delivery, permisos y respaldos.

## Datos iniciales confirmados
- Colaciones: 1/4 pollo, costillar, chuleta y lomito; $6.000 cada una.
- Cada colación permite elegir uno o dos agregados: mayo, arroz y papas fritas, sin recargo inicial.
- Bebidas: Coca-Cola 1,5 L $2.500; Fanta 500 cc $1.400; Sprite lata $1.200.
- Los productos por kilo o por porción deben admitir precio y cantidad configurables.

## Migración desde el trabajo realizado en Kizo
Revisar y portar, sin copiar dependencias innecesarias:
- Identidad visual y nombre El Pollo Fiero.
- Catálogo inicial y grupos de modificadores de colaciones.
- Inventario: artículos, movimientos, lotes/vencimientos, proveedores y recetas configurables.
- Registro de compras, ajustes y mermas.
- Pago por transferencia.
- Descuento de recetas al pagar, ampliándolo a todos los flujos de pago y con reversión segura.
- Compatibilidad de servidor con PORT, escucha pública del contenedor y ruta de base de datos persistente.
- Pruebas automatizadas y despliegue reproducible.

## Arquitectura inicial propuesta
- Frontend: PWA responsive, con modo de instalación y caché limitada a recursos estáticos.
- Backend: API HTTP con validación de esquemas y control de acceso por rol.
- Persistencia: SQLite para primera versión de un solo local, almacenada en volumen persistente y con copias de seguridad verificables.
- Despliegue: contenedor reproducible; variables y secretos fuera del repositorio.
- La aplicación debe poder ejecutarse localmente para pruebas y en Railway para una vista remota.

## Etapas y criterios de aceptación
1. Base independiente: estructura, autenticación, base de datos, migraciones y pantalla inicial.
2. POS: crear, editar, cobrar e imprimir pedidos de prueba; verificar los tres medios de pago.
3. Inventario y compras: entradas/salidas, vencimientos, mermas y trazabilidad.
4. Personal, caja y reportes.
5. Pruebas integrales desde tablet Android y Windows; respaldo y restauración.
6. Publicación remota. No habilitar cobros ni introducir datos reales hasta superar las pruebas.

## Límites
- No afirmar que un módulo funciona hasta probarlo.
- No desactivar controles de seguridad para forzar un despliegue.
- No activar planes pagados ni recursos que generen cobros sin autorización expresa.
- Mantener el proyecto Kizo original y la rama de adaptación intactos como referencia.
