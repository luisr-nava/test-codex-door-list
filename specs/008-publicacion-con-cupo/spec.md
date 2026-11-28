# Especificación de la feature 008 — Publicación con cupo

**Estado** — Implementado y verificado en Supabase local. Prerrequisito de Imágenes en eventos (feature 006).

**Implementación** — [Migración de publicación](../../supabase/migrations/20261128000003_require_capacity_to_publish_events.sql), [pruebas SQL](../../tests/db/event-prerequisites.test.sql) y [flujo de navegador](../../tests/e2e/registration-flow.spec.ts).

## Objetivo

El organizador puede publicar un evento cuando al menos un tipo de entrada ofrece una plaza. La validación usa el aforo global y las reglas vigentes de disponibilidad.

## Requisitos

- Permitir guardar el evento en borrador antes de configurar entradas. Para publicar o volver a publicar, debe tener al menos un tipo de entrada disponible y aforo global restante. La portada es opcional.
- Validar la publicación en la base de datos mediante una migración versionada que cubra todas las vías de escritura. Evaluar el cupo y la transición de estado en la misma transacción. Si falta cupo, conservar el estado previo y mostrar al organizador cómo corregirlo.
- Preservar la visibilidad de un evento publicado que agota su cupo mientras cumpla su regla de calendario. La reserva sigue rechazándose cuando no quedan plazas.
- Al revisar eventos ya publicados, distinguir entre un evento sin tipos de entrada configurados y uno cuyas plazas se agotaron. Registrar los primeros para revisión con sus organizadores y conservar los estados y las entradas existentes durante la migración. Aplicar la validación cuando esos eventos vuelvan a publicarse.

## Criterios de aceptación

1. Guardar como borrador un evento con aforo 1 y 0 tipos. Intentar publicarlo desde el panel y por una escritura directa autorizada. Ambos intentos se rechazan y el evento sigue en borrador.
2. Con los demás requisitos de publicación satisfechos, habilitar 1 tipo con 1 plaza y publicar. La prueba de integración de la feature 006 debe obtener el mismo resultado con portada y sin portada.
3. Reservar la plaza del evento publicado. Verificar que se emita una entrada, la disponibilidad pase de 1 a 0 y una segunda reserva se rechace. El evento sigue visible hasta el cierre si conserva el estado publicado.
4. Volver a borrador el evento con aforo agotado e intentar republicarlo con 0 plazas globales. Rechazar la transición aunque exista un tipo de entrada configurado.
