# Base de datos

## Tablas y relaciones

- `public.events`: evento perteneciente a `auth.users` mediante `owner_id`; incluye `title`, `description`, `starts_at`, `venue`, `max_capacity`, `status`, timestamps y UUID.
- `public.ticket_types`: tipos de entrada pertenecientes a `events` mediante `event_id` con borrado en cascada; nombre único por evento, capacidad positiva y timestamps.
- `public.registrations`: registro de asistente perteneciente a `events` y a `ticket_types`. La FK compuesta `(ticket_type_id, event_id)` garantiza que la entrada corresponda al evento; al borrar el evento, sus registros se eliminan en cascada.
- `public.events.published_at`: fecha de la última publicación del evento, utilizada como inicio de la serie diaria del panel.
- `public.tickets`: entradas emitidas para un único registro mediante `registration_id` único. Contiene un código único de 64 caracteres hexadecimales, estado `valid`, `used` o `revoke` y timestamp de emisión; solo el propietario del evento asociado puede leerlas.
- `public.event_covers`: estado opcional por evento, con revisión, token único, MIME, tamaño y texto alternativo. El borrado del evento elimina la fila en cascada.
- `public.event_cover_objects`: registro interno de candidatos, claves activas y claves retiradas. Conserva las claves retiradas para detectar cargas tardías en el bucket privado `event-covers`.

El enum `public.event_status` contiene `draft` y `published`. Hay índices para propietarios de eventos, eventos publicados por fecha, tipos por evento, registros por evento y registros por tipo.

## Restricciones y funciones

- Títulos, descripciones, lugares y nombres de entrada no pueden quedar vacíos tras recortar espacios.
- Capacidades de eventos y entradas deben ser mayores que cero.
- La capacidad combinada de entradas debe caber en el evento; se aplica mediante triggers de constraint, además de la validación de UI.
- `owner_id` y `event_id` no pueden cambiarse mediante actualización.
- La capacidad de una entrada no puede reducirse por debajo de sus registros confirmados.
- `registrations` impone email normalizado, formato básico, límites de longitud y un índice único `(event_id, email)`.
- `events.time_zone` guarda la zona IANA. `registration_closes_at`, `check_in_opens_at` y `check_in_closes_at` son `timestamptz`. La ventana se configura con ambos extremos y apertura anterior al cierre.
- `registration_is_open(event_status, timestamptz, timestamptz)` compara el instante de consulta con el cierre explícito de un evento publicado. `check_in_is_open(...)` usa apertura inclusiva y cierre exclusivo.
- Los triggers de publicación validan calendario, aforo global y cupo por tipo al pasar a `published`. La validación de cupo usa la misma transacción y bloquea los tipos existentes mientras comprueba disponibilidad.
- `get_public_events()` y `get_public_event_registration(uuid)` devuelven datos públicos solo cuando la regla de registro abierto se cumple. La lista pública resume tipos de entrada disponibles y plazas restantes por evento.
- `create_public_registration(...)` normaliza datos, valida vigencia, duplicados y capacidad, e inserta el registro devolviendo un código de resultado.
- `create_public_registration(...)` emite atómicamente una entrada después de crear el registro y devuelve su código secreto.
- `get_public_ticket(text)` solo devuelve una entrada cuando recibe su código completo y no expone acceso directo a la tabla.

## RLS y privilegios

RLS está habilitado en `events`, `ticket_types` y `registrations`.

- `events`: lectura pública de publicados y lectura del propietario; inserción, actualización y borrado solo para usuarios autenticados propietarios. La migración final permite crear eventos propios en cualquiera de los dos estados.
- `ticket_types`: lectura pública si el evento está publicado o pertenece al usuario; escritura solo para el propietario del evento.
- `registrations`: sin privilegios directos para `anon`; usuarios autenticados pueden leer únicamente registros de sus eventos. La creación pública ocurre exclusivamente mediante la RPC con `security definer`.
- `tickets`: sin privilegios directos para `anon`; los usuarios autenticados solo pueden leer tickets de eventos propios mediante RLS. La lectura pública por código ocurre exclusivamente mediante `get_public_ticket(text)`.
- Las RPC públicas tienen ejecución concedida a `anon` y `authenticated`, mientras que sus privilegios directos sobre `registrations` permanecen revocados.
- Las tablas de portadas tienen RLS y carecen de permisos directos para clientes. Las RPC internas se ejecutan con `service_role` desde el servidor. Las mutaciones confirman propietario y revisión bajo bloqueo del evento. El retiro físico reclama claves en PostgreSQL y borra mediante la API de Storage.

## Protección al eliminar eventos

- El trigger `BEFORE DELETE` de `events` cuenta las entradas emitidas a través de `registrations`, incluidos los estados `valid`, `used` y `revoke`. Un registro sin entrada emitida aporta cero.
- Si hay ventas, PostgreSQL rechaza el borrado antes de aplicar las cascadas y devuelve `PT409`, `EVENT_HAS_SOLD_TICKETS` y el total exacto en el detalle. La función interna tiene `EXECUTE` revocado para `PUBLIC`, `anon` y `authenticated`.
- En `READ COMMITTED`, el borrado espera el bloqueo de fila de `create_public_registration` y el trigger ve la venta si la emisión confirma primero. Si confirma primero el borrado, la RPC devuelve `EVENT_UNAVAILABLE`. Cuando la cascada detecta una venta que quedó fuera de la instantánea del borrado, PostgreSQL revierte la transacción con `40001`. Un nuevo intento obtiene el conflicto con el total.

## Migraciones existentes

- `20261125000000_create_events_and_tickets_types.sql`: crea enum, eventos, tipos de entrada, triggers, restricciones iniciales, grants y políticas RLS.
- `20261125000001_add_event_capacity_constraint.sql`: agrega o rellena `events.max_capacity` y establece la protección de capacidad combinada.
- `20261125000002_allow_selected_event_status.sql`: elimina la obligación de que un evento publicado tenga previamente un tipo de entrada y permite crear eventos propios con el estado elegido.
- `20261125000003_create_public_registrations.sql`: crea registros, unicidad por email/evento, FK compuesta, protección de capacidad, RLS y las RPC públicas de lectura y alta.
- `20261126000004_create_tickets.sql`: crea las entradas emitidas, sus estados, la emisión atómica durante el registro y su consulta pública mediante código secreto.
- `20261126000005_rename_ticket_tables.sql`: aplicada; renombra `tickets_types` a `ticket_types` y `ticket` a `tickets`, y centraliza la regla de registro abierto.
- `20261126000007_add_event_published_at.sql`: añade la fecha de publicación y la conserva al publicar un evento.
- `20261126000008_allow_owners_to_read_tickets.sql`: permite por RLS que cada organizador autenticado lea los tickets de sus propios eventos para exportar asistentes.
- `20261126000006_fix_ticket_type_capacity_trigger.sql`: aplicada; actualiza la función del trigger de capacidad para consultar `ticket_types`.
- `20261126000009_add_public_event_availability_summary.sql`: añade a la RPC pública de eventos el resumen de tipos de entrada disponibles y plazas restantes.
- `20261126000010_add_ticket_check_in.sql`: aplicada; agrega `tickets.checked_in_at` y la RPC autenticada `check_in_ticket`, que comprueba la propiedad del evento y marca el uso de forma atómica.
- `20261128000002_event_calendar.sql` materializa la zona y el cierre de registro de los eventos existentes. Mantiene pendientes las ventanas de ingreso históricas y actualiza las RPC de consulta, reserva e ingreso.
- `20261128000003_require_capacity_to_publish_events.sql` exige cupo global y por tipo al publicar o republicar y conserva el estado de los eventos ya publicados.
- `20261128000001_protect_sold_events.sql`: protege el borrado de eventos con entradas emitidas y comunica el total al panel.
- `20261128000600_add_event_covers.sql`: crea las tablas y el bucket privado, extiende las lecturas públicas y define las transacciones de revisión y retiro.
