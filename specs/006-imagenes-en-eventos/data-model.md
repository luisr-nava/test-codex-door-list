# Modelo de datos — Portadas de eventos

## Event

La relación con el estado de portada es opcional y de uno a uno. El evento aporta la identidad, el permiso de edición, la visibilidad de las vistas públicas y el título vigente para el texto alternativo. Los eventos existentes parten sin portada y se leen sin backfill.

## event_covers

| Campo | Tipo previsto | Regla |
|---|---|---|
| `event_id` | UUID, PK y FK a `events.id` | Una fila por evento, borrado relacional en cascada |
| `revision` | Texto opaco | Cambia en cada mutación efectiva. La ausencia de fila se representa con revisión inicial `0` |
| `cover_token` | Texto nullable y único | 64 caracteres hexadecimales de un generador criptográfico. Se asigna en cada carga nueva y nunca se reutiliza |
| `content_type` | Texto nullable | MIME validado de JPEG, PNG o WebP |
| `byte_size` | Entero nullable | De 1 a 5 000 000 inclusive |
| `alt_text` | Texto nullable | Se recortan los espacios de los extremos. El texto en blanco se persiste como nulo |

Una fila sin portada conserva la revisión y todos los campos de imagen en nulo. Una portada vigente tiene token, MIME y tamaño. El bucket privado `event-covers` utiliza el token como clave inmutable. La DB y el bucket limitan el acceso directo a las operaciones internas autorizadas. La proyección pública anida `cover: null` o `cover: { url, altText }` y resuelve `altText` con el título en la lectura cuando el valor persistido es nulo. El objeto público no incluye datos del organizador ni metadatos de persistencia.

## Cambios de estado

| Operación | Estado confirmado | Consistencia |
|---|---|---|
| Agregar o reemplazar | Portada y alternativa nuevas bajo la siguiente revisión | Validar y subir con token nuevo. En una transacción, bloquear el evento, comprobar propiedad y revisión, y confirmar la referencia |
| Editar alternativa | Mismo token, alternativa nueva y siguiente revisión | Bloquear y confirmar bajo el mismo permiso y revisión. Una alternativa vacía toma el título vigente en las lecturas |
| Quitar | Sin portada y con siguiente revisión | La referencia se limpia antes de borrar el objeto |
| Retirar el evento de ambas vistas | Los metadatos siguen vinculados al evento | El GET público deja de entregar sus bytes. Si vuelve a ser visible, la portada vigente puede mostrarse |
| Borrar el evento | Se elimina la referencia al borrar el evento | El objeto queda programado para retiro. Un fallo del borrado conserva los metadatos y su visibilidad |
| Carga o activación fallida | Se conserva la última revisión confirmada | Retirar solo el candidato que quedó fuera de la referencia vigente. Si se perdió la confirmación de la transacción, reconciliar el estado antes de borrar |

## Retiro de objetos

La activación y la eliminación guardan las claves retiradas en una cola interna de limpieza en la misma transacción que modifica la referencia. El cambio de visibilidad es inmediato porque la entrega comprueba la vigencia en base de datos. El servicio de limpieza usa la API de Storage para borrar las claves y reintenta fallos de forma idempotente.

Registrar candidatos antes de subirlos con un vencimiento operativo y un límite de duración para la carga. La activación y la reconciliación coordinan su estado en PostgreSQL. Solo se retiran candidatos vencidos que ya no pueden activarse, o claves retiradas de forma definitiva. Antes de borrar, la tarea confirma que ninguna referencia vigente utiliza la clave. La cola y los candidatos pueden compartir una tabla interna de seguimiento sin acceso directo de usuarios. Una confirmación de carga tardía queda sujeta a la siguiente reconciliación.
