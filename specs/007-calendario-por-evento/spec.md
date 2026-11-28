# Especificación de la feature 007 — Calendario por evento

**Estado** — Implementado y verificado en Supabase local. Prerrequisito de Imágenes en eventos (feature 006).

**Implementación** — [Migración de calendario](../../supabase/migrations/20261128000002_event_calendar.sql), [pruebas SQL](../../tests/db/event-prerequisites.test.sql) y [flujo de navegador](../../tests/e2e/registration-flow.spec.ts).

## Objetivo

El organizador configura el horario de cada evento. La cartelera, el registro y la puerta usan la zona y los límites guardados para ese evento.

## Requisitos

- Guardar una zona horaria IANA por evento. Interpretar la edición de horarios y presentar la fecha en esa zona. Persistir los instantes de inicio, cierre de registro, apertura de ingreso y cierre de ingreso en UTC.
- Exigir el cierre de registro y ambos límites de ingreso al publicar un evento nuevo o republicar uno existente. Validar que la apertura de ingreso preceda al cierre. El organizador debe resolver un horario local ambiguo o inexistente antes de guardarlo.
- Centralizar la vigencia pública. Un evento publicado aparece en la cartelera y el registro hasta su cierre de registro, excluido el instante de cierre. La aceptación de nuevas reservas usa ese mismo límite y conserva la validación de cupo.
- Aceptar ingresos desde la apertura inclusive hasta el cierre exclusivo. El servidor comprueba esos límites cuando registra el ingreso. Se conservan los permisos y estados de entrada existentes.

## Transición de eventos existentes

- Crear una migración versionada. Inicializar la zona de los eventos existentes en `America/Argentina/Buenos_Aires`, la zona que usa la regla actual, y conservar el instante de inicio guardado. El organizador puede corregir la zona.
- Inicializar el cierre de registro en la medianoche local que inicia el día posterior al inicio del evento. Guardar ese resultado como un instante explícito para conservar el límite que ya aplica a esos eventos. En adelante, cambiar el inicio o la zona no recalcula el cierre automáticamente.
- Los eventos existentes carecen de horarios históricos de ingreso que permitan una asignación fiable. Dejarlos pendientes de configuración y pedir al organizador que guarde ambos límites antes de habilitar nuevos check-ins. Conservar las entradas y los check-ins ya registrados.

## Criterios de aceptación

1. Configurar eventos en `America/Argentina/Buenos_Aires` y `America/New_York` con la misma hora local de inicio y cierre. Verificar que el panel y las vistas públicas muestren sus horas locales y que cada registro cierre en el instante UTC que corresponde. En cada caso, la cartelera y el registro muestran el evento justo antes de su cierre, y desde el cierre lo retiran y rechazan nuevas reservas.
2. En una zona con cambio de hora, verificar que un horario ambiguo o inexistente requiera resolución antes de guardarse. Para una ventana válida, probar el instante anterior a la apertura, la apertura exacta y el cierre exacto. Solo la segunda solicitud está dentro de la ventana.
3. Migrar un evento publicado con el registro abierto bajo la regla anterior. Verificar que siga visible hasta el instante equivalente al límite anterior, que conserve el inicio y los registros de ingreso existentes y que pida configurar la ventana antes de admitir otro ingreso.
4. Tras migrar un evento, editar su inicio y comprobar que el cierre explícito conserva su instante hasta que el organizador lo edite.
