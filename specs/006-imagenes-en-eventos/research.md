# Investigación — Portadas de eventos

## Vigencia de los enlaces

**Decisión.** Usar un bucket privado `event-covers` y entregar la imagen a través de un GET de la aplicación identificado por un token aleatorio de 256 bits por versión. En cada solicitud, consultar la portada vigente y la visibilidad del evento. Responder con `Cache-Control: no-store` incluso ante error, sin redirección, respuestas condicionales ni optimización de imagen con caché intermedia.

**Fundamento.** FR-010 depende de la visibilidad pública al momento de la solicitud. La consulta de portada debe usar los criterios de `get_public_events` y `get_public_event_registration` tras integrar [Calendario por evento](../007-calendario-por-evento/spec.md). La entrega procede si cualquiera de las dos vistas incluye el evento. Un evento publicado con el cupo agotado conserva su visibilidad hasta el cierre según [Publicación con cupo](../008-publicacion-con-cupo/spec.md).

**Alternativas evaluadas.** Bucket público, URL firmada y proxy del optimizador de imágenes. Esas opciones permiten reutilizar enlaces o respuestas durante un período posterior al retiro. El bucket privado permite descargar mediante credenciales del servidor. [Supabase Storage — buckets privados](https://supabase.com/docs/guides/storage/buckets/fundamentals).

## Autorización y consistencia de las mutaciones

**Decisión.** Gestionar la portada desde la edición de un evento ya guardado mediante handlers autenticados. Mantener los metadatos en una tabla con RLS y sin acceso directo desde clientes. Validar la sesión con el cliente de servidor existente. Las funciones de mutación de uso interno reciben la identidad verificada y vuelven a comprobar la propiedad del evento al bloquear su fila. Usar una credencial privilegiada solo en el servidor para Storage y las funciones internas.

**Fundamento.** El panel opera actualmente con RLS de propietario. Una tabla separada evita exponer identificadores de portadas mediante los permisos de lectura ya establecidos sobre `events`. La secuencia validar, subir con clave nueva y activar en PostgreSQL conserva la portada anterior ante fallo de validación, carga o activación. La revisión por evento impide que una pestaña obsoleta quite o edite una portada nueva. La eliminación de objetos es posterior, con reintentos por una tarea de mantenimiento sobre claves retiradas y una reconciliación de objetos huérfanos que respete cargas en curso.

**Alternativas evaluadas.** Incluir los campos en `events` exige modificar los permisos públicos de esa tabla. Sobrescribir el objeto en el mismo nombre reviviría enlaces antiguos. Borrar objetos mediante SQL deja bytes huérfanos. Usar la API de eliminación de Storage. [Supabase Storage — eliminación de objetos](https://supabase.com/docs/guides/storage/management/delete-objects).

## Validación de archivos y transporte

**Decisión.** Usar un cuerpo binario en el PUT de la imagen, con límite estricto de 5 000 000 bytes aplicado durante la lectura, y un PATCH JSON para texto alternativo en una portada existente. Cuando el reemplazo incluya texto alternativo, transportarlo como metadato codificado UTF-8 en la misma solicitud para confirmar imagen y texto en una sola operación. Comprobar bytes reales, formato y estructura completa de JPEG, PNG y WebP, con detección expresa de APNG y WebP animado y una comprobación de decodificación en el servidor. El bucket refuerza el límite y la lista MIME. El hosting de Next debe admitir al menos 5 000 000 bytes de cuerpo de entrada y de salida.

**Fundamento.** La extensión, el MIME del navegador y una firma inicial no identifican archivos truncados ni animación. El transporte binario evita sobrecarga multipart y permite cortar al superar el límite. El servidor controla la activación, el MIME de salida y el nombre opaco. Las pruebas incluyen archivos válidos al límite y entradas falsamente etiquetadas.

**Decodificación.** Declarar Sharp directamente tras aprobar la instalación. La versión 0.35.5 figura de forma opcional en el lockfile y la aplicación no debe depender de esa instalación indirecta. Revisar los chunks `acTL`, `fcTL` y `fdAT` en PNG, además del indicador en `VP8X` y los chunks `ANIM` y `ANMF` en WebP. Decodificar el contenido con detección estricta de truncamiento y conservar los bytes verificados. Medir los límites de memoria y dimensiones que admite la plataforma. Si se agotan los recursos de decodificación, tratarlo como fallo de procesamiento y conservar la portada confirmada. La especificación define el límite de bytes del archivo. [Sharp](https://github.com/lovell/sharp/blob/v0.35.5/docs/src/content/docs/api-constructor.md) · [PNG 3](https://www.w3.org/TR/png-3/#11Animation) · [WebP RIFF](https://developers.google.com/speed/webp/docs/riff_container#animation).

**Alternativas evaluadas.** Carga directa al bucket desde el cliente requiere permisos de staging, validación posterior y limpieza adicional. Multipart añade sobrecarga al límite del runtime. La lectura de metadatos del decodificador solo inspecciona cabeceras y puede aceptar archivos truncados. [Supabase Storage — cargas estándar](https://supabase.com/docs/guides/storage/uploads/standard-uploads).

## Presentación y verificación

**Decisión.** Dos páginas de servidor dinámicas conservan sus lecturas existentes. Un componente compartido delimita el estado de carga y fallo en cliente y muestra una imagen nativa de la misma aplicación. El CSS reserva 16:9 y centra con `object-fit: contain`. El título, los datos y el CTA se presentan sobre superficies propias. La prueba integral reutiliza Next, Playwright y Supabase local del repo.

**Fundamento.** La altura queda determinada desde el primer render y la carga de la imagen no condiciona la navegación ni la reserva. El marcador permanece visible mientras la imagen está pendiente y queda fuera del árbol accesible. El texto alternativo final se obtiene del título vigente al leer cada vista.

**Alternativas evaluadas.** Recorte para llenar el contenedor, fondo a partir de cada imagen y optimización compartida con caché. La especificación pide ver la imagen completa, contraste estable y revalidar el acceso por solicitud.
