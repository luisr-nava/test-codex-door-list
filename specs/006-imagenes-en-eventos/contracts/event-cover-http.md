# Contrato HTTP — Portada de evento

## Gestión autenticada

`/api/events/[eventId]/cover` requiere `Authorization: Bearer <token>` y permiso vigente de edición. El handler valida la sesión antes de aceptar bytes y la mutación comprueba de nuevo el permiso en la transacción.

| Método | Entrada | Resultado |
|---|---|---|
| GET | Id del evento | 200 con el estado guardado |
| PUT | Cuerpo binario de 1 a 5 000 000 bytes. `Content-Type` declara el MIME. El encabezado opcional `Event-Cover-Alt` contiene texto UTF-8 codificado como base64url | 200 con la nueva portada y su texto alternativo guardado. Encabezado ausente o vacío equivale a alternativa en blanco |
| PATCH | JSON `{ "altText": "…" }`. Cadena vacía o nulo limpian la alternativa | 200 con la misma portada y su texto actualizado. 409 si ya no hay portada |
| DELETE | Sin cuerpo | 200 con `cover: null`. Quitar una portada ya ausente con revisión coincidente devuelve ese mismo estado |

Estado devuelto en JSON `{ revision: string, cover: { altText: string | null } | null }`. El estado autenticado devuelve la alternativa guardada y el estado de presencia. La respuesta incluye `ETag` con la revisión entre comillas. Las escrituras requieren esa revisión en `If-Match`. Una revisión desactualizada devuelve 412 y permite recargar el estado antes de reintentar. Las respuestas de gestión llevan `Cache-Control: private, no-store`.

### Errores de gestión

| Estado | Caso |
|---|---|
| 400 | Id, metadatos, cuerpo o revisión mal formados |
| 401 | Sesión ausente o inválida |
| 404 | Evento inexistente o fuera del permiso de edición vigente |
| 409 | Edición de alternativa sin portada vigente |
| 412 | Revisión desactualizada |
| 413 | Archivo mayor a 5 000 000 bytes |
| 415 | Formato real o animación fuera de los admitidos |
| 422 | Imagen reconocible pero dañada o incompleta |
| 428 | Falta `If-Match` |
| 503 | Fallo transitorio de Storage o de procesamiento |

Los errores devuelven `{ error: string }` en español. Los mensajes de archivo inválido piden elegir otra imagen. Los fallos transitorios permiten reintentar y conservan el estado confirmado.

## Entrega pública

`GET /portadas/[coverToken]` funciona sin sesión. Una solicitud nueva devuelve 200 solo cuando el token identifica la portada vigente, el evento aparece en al menos una vista pública y Storage entrega la imagen. La respuesta contiene los bytes y el `Content-Type` validado. Ante token mal formado, desconocido, retirado, evento invisible u objeto ausente, devuelve 404. Ante fallo transitorio devuelve 503. Los errores son genéricos y no exponen identificadores de eventos, paths privados ni respuestas internas del proveedor.

Todas las respuestas incluyen `Cache-Control: no-store`. El GET sirve la imagen directamente y evita redirecciones, URLs firmadas, caché de optimización o respuestas 304 que permitan reutilizar bytes. Una solicitud iniciada tras la confirmación de un reemplazo, retiro o cambio de visibilidad se evalúa con el estado nuevo.

Las lecturas que alimentan la cartelera y el registro agregan `cover: null` o `cover: { url: string, altText: string }` al evento visible. El URL es relativo al origen de la aplicación. El texto alternativo se resuelve con la descripción guardada de la imagen o el título vigente del evento. Los contratos de disponibilidad y registro siguen usando sus campos actuales.
