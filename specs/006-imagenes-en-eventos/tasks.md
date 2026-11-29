---
description: "Checklist de implementación de la feature 006, Imágenes en eventos"
---

# Tareas de implementación — Imágenes en eventos

**Insumos** — [Especificación](spec.md), [plan](plan.md), [investigación](research.md), [modelo de datos](data-model.md), contratos [HTTP](contracts/event-cover-http.md) y de [interfaz](contracts/event-cover-ui.md), y [guía de verificación](quickstart.md).

**Convenciones** — `[P]` identifica tareas que pueden ejecutarse en paralelo una vez satisfechas sus dependencias. `[US1]`, `[US2]` y `[US3]` identifican la historia. Las rutas parten de la raíz del repositorio. Los puntos de control usan los escenarios de `quickstart.md` y las suites existentes.

**Prerrequisitos de implementación** — [007 · Calendario por evento](../007-calendario-por-evento/spec.md) y [008 · Publicación con cupo](../008-publicacion-con-cupo/spec.md) se implementaron y verificaron en Supabase local. T004 debe conservar el orden posterior a las migraciones `20261128000002` y `20261128000003`.

## Fase 1 — Preparación

- [X] T001 Incorporar Sharp 0.35.5 como dependencia directa en `package.json` y `package-lock.json` tras obtener la aprobación de instalación. Confirmar que el binario funciona en el runtime Node del proyecto.
- [X] T002 Configurar `scripts/run-e2e.mjs` y `playwright.config.ts` para pasar la credencial local de Storage al proceso servidor de Next y excluirla del entorno público y los logs. Registrar el procedimiento local en `tests/e2e/README.md`.

## Fase 2 — Fundamentos compartidos

- [X] T003 [P] Definir en `lib/types.ts` el estado autenticado `{ revision, cover }`, la proyección pública `cover` con `{ url, altText }` o `null` y el mapeo tipado que usarán las lecturas públicas. Aplicar los contratos de `specs/006-imagenes-en-eventos/contracts/event-cover-http.md`.
- [X] T004 [P] Crear la migración `supabase/migrations/20261128000600_add_event_covers.sql` con RLS, permisos internos, el bucket privado `event-covers` y el registro interno de candidatos y claves retiradas. Aplicar `data-model.md` a los campos `event_covers.event_id`, `event_covers.revision`, `event_covers.cover_token`, `event_covers.content_type`, `event_covers.byte_size` y `event_covers.alt_text`. Garantizar la relación opcional uno a uno, el borrado relacional en cascada y la coherencia entre portada vigente y fila sin portada.
- [X] T005 [P] Agregar en `lib/supabase/server.ts` un cliente privilegiado exclusivo del servidor para el bucket y las RPC internas. Reutilizar la validación de sesión existente para identificar al solicitante y mantener las credenciales fuera de la UI.

**Punto de control** — Los contratos, los permisos y el almacenamiento privado están definidos antes de integrar las historias.

## Fase 3 — US1 · Agregar una portada al evento (P1)

**Objetivo** — Guardar una portada opcional desde el panel y mostrarla con su alternativa en las dos vistas públicas.

**Prueba independiente** — En eventos propios visibles, agregar portadas con alternativa escrita y en blanco. Confirmar imagen y alternativa accesible en ambas vistas. Guardar y publicar otro evento sin portada. Verificar los formatos estáticos admitidos, los archivos válidos al límite de bytes y los rechazos de `quickstart.md`.

- [X] T006 [P] [US1] Implementar en `lib/event-covers/validate-image.ts` la lectura binaria limitada, identificación por bytes, detección de APNG y WebP animado y decodificación estricta con Sharp para detectar archivos dañados. Aplicar `data-model.md` a `event_covers.content_type` y `event_covers.byte_size` y distinguir los errores de validación y procesamiento del contrato HTTP.
- [X] T007 [P] [US1] Agregar en `supabase/migrations/20261128000600_add_event_covers.sql` las RPC internas para consultar el estado, registrar candidatos y activar la primera portada o reemplazarla. Generar el token en servidor y registrar el candidato con vencimiento antes de subirlo. Bloquear el evento, comprobar propiedad y revisión y confirmar los metadatos junto con el retiro de la clave anterior. Aplicar `data-model.md` a `event_covers.revision`, `event_covers.cover_token` y `event_covers.alt_text`.
- [X] T008 [P] [US1] Construir `components/event-cover.tsx` según el contrato de interfaz. Reservar el área 16:9 hasta 30 rem y mostrar una imagen nativa centrada y completa sobre superficie neutra. Mantener el marcador decorativo durante carga, ausencia o fallo y exponer la alternativa cuando se cargue la imagen. Aplicar `door-list-ui` a esta tarea y a las demás tareas de UI.
- [X] T009 [US1] Extender las versiones integradas de `get_public_events` y `get_public_event_registration` y crear la consulta interna por token en `supabase/migrations/20261128000600_add_event_covers.sql`, después de T007. Proyectar la portada vigente con alternativa derivada del título actual cuando proceda. Entregar la imagen mientras el evento aparezca en al menos una vista según la regla de cierre explícito. Conservar la visibilidad de eventos publicados con cupo agotado y exponer solo los campos previstos en el contrato HTTP.
- [X] T010 [P] [US1] Implementar la lectura autenticada y la carga en `lib/event-covers/service.ts` y `app/api/events/[eventId]/cover/route.ts` tras T006 y T009. Verificar sesión y pertenencia antes de consumir el cuerpo, exigir `If-Match`, decodificar `Event-Cover-Alt` y subir con token criptográfico nuevo y clave inmutable antes de activar. Limitar la duración de la carga y reconciliar cualquier activación de resultado incierto antes de retirar el candidato. Responder con el estado, `ETag`, política de caché y errores en español del contrato HTTP.
- [X] T011 [P] [US1] Implementar `GET` en `app/portadas/[coverToken]/route.ts` tras T009. Resolver la vigencia y la visibilidad para cada solicitud, descargar bytes directamente del bucket privado y usar el MIME validado. Aplicar `no-store` también a errores. Responder con los estados del contrato HTTP incluso ante solicitudes condicionales.
- [X] T012 [P] [US1] Mapear la proyección de portada de ambas RPC en `lib/registrations/data.ts` tras T009. Construir la URL relativa en un solo lugar y conservar los contratos de disponibilidad y registro.
- [X] T013 [P] [US1] Agregar el selector de archivo y la alternativa en `app/organizador/event-cover-editor.tsx` e integrarlos para eventos guardados en `app/organizador/page.tsx` tras T010. Mostrar estado guardado, formatos, límite y alternativa por título. Controlar progreso, envíos duplicados y errores en español. Permitir guardar sin portada y publicar sin ella cuando el evento cumpla las reglas de los prerrequisitos.
- [X] T014 [P] [US1] Integrar `components/event-cover.tsx` en las tarjetas de `app/page.tsx` tras T008 y T012. Conectar la portada vigente o el marcador con los datos del evento y conservar la acción que abre su registro.
- [X] T015 [P] [US1] Integrar `components/event-cover.tsx` en `app/eventos/[eventId]/registro/page.tsx` tras T008 y T012. Mostrar la portada o marcador después del nombre, la fecha y la sede y permitir usar el formulario mientras se descarga la imagen.

**Punto de control** — La primera portada es visible en ambos puntos públicos y su enlace requiere vigencia. Los dos recorridos se pueden probar juntos cuando estén listas T011, T013, T014 y T015.

## Fase 4 — US2 · Distinguir eventos y llegar a la reserva (P1)

**Objetivo** — Mantener legibles los datos del evento y accesible la reserva en todos los estados de la portada.

**Prueba independiente** — A 375 px y 1440 px, abrir ambas vistas con imágenes horizontales, verticales y cuadradas, una ausente y una fallida. Retrasar el GET al menos 3 segundos y medir 0 px de desplazamiento atribuible a la portada. Comprobar contraste, orden, altura de controles, foco y navegación al formulario con teclado según `quickstart.md` y SC-001 a SC-005.

- [X] T016 [P] [US2] Ajustar la jerarquía de fecha, datos, disponibilidad y acción al final de la tarjeta en `app/page.tsx` tras T014. Usar una columna en móvil y una cuadrícula de escritorio que conserve columnas con uno o dos eventos. Verificar igual altura con datos idénticos y cualquier portada o marcador.
- [X] T017 [P] [US2] Aplicar el diseño de una columna móvil y dos en escritorio en `app/eventos/[eventId]/registro/page.tsx` tras T015. Incorporar «Ir al formulario» en móvil con destino enfocable y conservar la jerarquía del nombre, la fecha y la sede antes de la portada.
- [X] T018 [P] [US2] Revisar foco, altura e interacción por teclado de los controles de reserva y ajustar donde haga falta en `app/eventos/[eventId]/registro/registration-form.tsx`. Mantener sus flujos actuales con cupo disponible y agotado.

**Punto de control** — La fecha y la acción conservan su jerarquía, los textos alcanzan 4,5:1 sobre su superficie y los controles alcanzan 2,75 rem con foco visible.

## Fase 5 — US3 · Actualizar o quitar una portada (P2)

**Objetivo** — Aplicar cambios sobre la revisión vigente y revocar enlaces retirados al confirmar la mutación.

**Prueba independiente** — Partir de un evento propio con portada. Editar y limpiar la alternativa, cambiar el título, reemplazar la imagen y quitarla. Consultar ambas vistas y el enlace anónimo después de cada cambio. Desde otra cuenta intentar las mutaciones y, desde dos pestañas, comprobar el conflicto de revisión. Simular fallo de Storage y comprobar que se conserva la portada confirmada o se reintenta el retiro según corresponda.

- [X] T019 [US3] Agregar a `supabase/migrations/20261128000600_add_event_covers.sql` las RPC de editar alternativa y quitar portada, el retiro en caso de borrado del evento y las operaciones internas para reclamar y reconciliar objetos. Comprobar propiedad y revisión bajo bloqueo, preservar el token en la edición, encolar claves retiradas en la misma transacción y coordinar el vencimiento de candidatos con activaciones concurrentes según `data-model.md`.
- [X] T020 [P] [US3] Implementar `PATCH` y `DELETE` en `lib/event-covers/service.ts` y `app/api/events/[eventId]/cover/route.ts` tras T019. Validar el cuerpo y la revisión, distinguir ausencia, conflicto de revisión y falta de permisos, y devolver alternativa, revisión y encabezados según el contrato HTTP.
- [X] T021 [P] [US3] Implementar la retirada idempotente con la API de Storage en `lib/event-covers/reconcile.ts` y exponer un comando de mantenimiento en `scripts/reconcile-event-covers.mjs` tras T019. Comprobar vigencia antes de borrar, reintentar fallos y detectar objetos registrados que lleguen tarde tras vencer su candidatura.
- [X] T022 [US3] Agregar reemplazo, edición o limpieza de la alternativa sin archivo y eliminación en `app/organizador/event-cover-editor.tsx` tras T020. Ante fallo conservar el estado confirmado y ante 412 permitir recargar la revisión antes de reintentar. Reflejar la ausencia de portada después de quitarla.
- [X] T023 [P] [US3] Integrar los intentos de limpieza posteriores a confirmación en `lib/event-covers/service.ts` tras T020 y T021. Conservar las claves pendientes cuando falle Storage y preservar el resultado de la mutación confirmada.

**Punto de control** — Las dos vistas muestran la última revisión confirmada, una solicitud nueva al enlace retirado devuelve 404 y los reintentos mantienen intacta cualquier clave vigente.

## Fase 6 — Verificación y documentación

- [X] T024 [P] Documentar el flujo de entrega y mantenimiento en `docs/architecture.md`, el esquema y los permisos en `docs/database.md` y el alcance entregado en `docs/project-status.md`.
- [X] T025 [P] Ejecutar lint, pruebas existentes y los escenarios de `specs/006-imagenes-en-eventos/quickstart.md` con Supabase local, previa aprobación para el acceso local. Verificar publicación y aforo de 1 a 0 con una sola emisión y rechazo de la segunda reserva, con y sin portada. Comprobar 200 antes del cierre explícito de dos eventos en zonas distintas y 404 desde el cierre. Verificar también borrador, revocación, ausencia de objeto y reintento de limpieza tras fallo de Storage.
- [X] T026 [P] Aplicar `impeccable` a las vistas de `app/page.tsx` y `app/eventos/[eventId]/registro/page.tsx`. Contrastar los estados normales y de fallo con `DESIGN.md`, `PRODUCT.md`, `specs/006-imagenes-en-eventos/contracts/event-cover-ui.md` y SC-001 a SC-005.
- [X] T027 Verificar la carga y descarga de un archivo válido de 5 000 000 bytes en el entorno elegido, siguiendo `specs/006-imagenes-en-eventos/quickstart.md` y usando `app/api/events/[eventId]/cover/route.ts` y `app/portadas/[coverToken]/route.ts`. Ida y vuelta verificada en `http://localhost:3000/` con Supabase local de pruebas. La validación en Vercel queda documentada en la guía.

## Dependencias y ejecución

- **Fases** — Calendario y publicación verificados → Preparación → Fundamentos → US1 → mejoras de US2 y US3 → verificación y documentación. US2 y US3 pueden avanzar en paralelo después de US1 porque trabajan en superficies diferentes.
- **US1** — T006, T007 y T008 pueden avanzar en paralelo. T009 sigue a T007 porque comparten migración. Tras T009, T010, T011 y T012 pueden avanzar en paralelo cuando T006 también esté lista. T014 y T015 pueden integrarse en paralelo después de T008 y T012.
- **US2** — T016, T017 y T018 se pueden ejecutar en paralelo. T016 depende de la integración de la cartelera en T014 y T017, de la integración del registro en T015.
- **US3** — T020 y T021 pueden avanzar en paralelo después de T019. T022 parte de T020 y puede avanzar mientras se crea el reconciliador. T023 requiere T020 y T021 y puede avanzar en paralelo con T022.

## Estrategia de entrega

1. Completar US1 sobre los fundamentos y validar el MVP con un evento propio publicado. El recorrido debe permitir guardar la primera portada, abrirla en ambas vistas y seguir guardando o publicando eventos sin ella.
2. Completar US2 y US3 como incrementos verificables. US2 cubre lectura y reserva durante carga o fallo. US3 cubre edición, reemplazo, retiro y recuperación ante fallos.
3. Cerrar con la revisión visual, la paridad de reservas, la reconciliación y la verificación de transporte del despliegue.
