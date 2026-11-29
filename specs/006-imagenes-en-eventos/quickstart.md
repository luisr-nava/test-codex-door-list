# Verificación — Portadas de eventos

Ejecutar tras implementar la feature. Se requiere Supabase local con las migraciones de [calendario](../007-calendario-por-evento/spec.md), [publicación](../008-publicacion-con-cupo/spec.md) y portadas aplicadas, Docker, Node.js compatible con el proyecto y Chromium de Playwright. El runner debe pasar la credencial local de Storage al servidor de Next sin publicarla en el navegador ni en logs. Mantener libres los puertos 3100 y 4317. Consultar [la guía del runner](../../tests/e2e/README.md).

Con la CLI de Supabase disponible, ejecutar `supabase start` desde la raíz del repo. En una instancia ya iniciada con migraciones pendientes, aplicar `supabase migration up --local`. Si falta Chromium, instalarlo con `npx.cmd playwright install chromium`. Ejecutar los pasos que requieren acceso a la base de datos o instalación con la aprobación del repo.

Desde la raíz del repo:

```powershell
npm.cmd run lint
npm.cmd test
npm.cmd run test:e2e
```

Para revisión manual, iniciar `npm.cmd run dev` con la configuración local de servidor y abrir `http://localhost:3000/organizador`. Preparar dos organizadores de prueba y eventos que cumplan las reglas vigentes de publicación. Incluir imágenes horizontales, verticales y cuadradas, una imagen clara, una oscura, una de alto detalle y un evento sin portada. Para las validaciones de abajo, abrir las vistas públicas en una sesión anónima.

| Escenario | Acción | Resultado esperado |
|---|---|---|
| Gestión y alternativa | Agregar portada a un evento propio, editar la alternativa, borrarla, cambiar el título, reemplazar la portada y quitarla | Ambas vistas muestran el mismo archivo vigente, reflejan los textos guardados, recurren al título actual al quedar en blanco y muestran marcador tras quitar |
| Tipos y tamaño | Enviar JPEG, PNG y WebP estáticos. Probar 5 000 000 y 5 000 001 bytes de PNG válido, formato no admitido renombrado a JPEG, JPEG/PNG/WebP truncados, APNG y WebP animado | Se guardan los archivos válidos hasta el límite. Los demás reciben el aviso correspondiente y conservan la última portada. Usar un chunk tEXt válido ajustado para alcanzar el tamaño exacto de los PNG |
| Límites de despliegue | Repetir la carga y la descarga de 5 000 000 bytes en el entorno de despliegue elegido para la app | La plataforma admite el archivo completo de ida y vuelta |
| Fallo y conflicto | Simular un fallo de Storage durante el reemplazo. Guardar cambios incompatibles desde dos pestañas abiertas sobre la misma revisión | La portada anterior sigue visible tras el fallo. Solo se confirma la escritura con la revisión vigente. La pestaña obsoleta recibe un aviso y puede recargar |
| Permisos y enlaces | Desde la segunda cuenta intentar las tres mutaciones. En una sesión anónima copiar la URL vigente y repetir GET tras reemplazar, quitar o pasar a borrador | Se rechaza la cuenta ajena. El GET entrega 200 solo mientras corresponda y luego 404 en una nueva solicitud, incluso si se intenta una petición condicional. Verificar `Cache-Control: no-store` y la inaccesibilidad del objeto directamente en Storage |
| Cierre por evento | Preparar dos eventos publicados con portada en `America/Argentina/Buenos_Aires` y `America/New_York`. Usar la misma hora local para el cierre explícito. Consultar la cartelera, el registro y el enlace directo justo antes de cada cierre, en el instante de cierre y después | Cada evento se retira en su propio instante de cierre y el enlace de portada pasa de 200 a 404 para las nuevas solicitudes. El otro evento sigue visible si su registro permanece abierto |
| Layout y accesibilidad | En ambas vistas probar 375 px y 1440 px. Demorar 3 segundos el GET de imagen y después forzar su fallo. Medir los rectángulos del área y del contenido antes y después. Navegar con teclado y revisar la imagen en el árbol accesible y con lector de pantalla | La portada se ve completa, el área conserva 16:9 hasta 30 rem y el desplazamiento atribuible es 0 px. El marcador aparece sin anunciarse como imagen. Se cumplen contraste, foco, altura, columnas, navegación al formulario y contenido alternativo según el [contrato UI](contracts/event-cover-ui.md) |
| Publicación, disponibilidad y emisión | Configurar un evento con aforo 1 y un tipo con cupo 1. Publicar, reservar y consultar ambas vistas en fixtures independientes equivalentes con portada y con marcador. Intentar una segunda reserva | Ambos casos se publican, pasan de 1 plaza a 0, emiten una única entrada y rechazan la segunda reserva con el mismo resultado. El receptor local verifica el correo. La portada sigue entregable para el evento visible con cupo agotado |
| Retiro físico | Forzar un fallo de borrado de Storage después de reemplazar o quitar. Ejecutar la tarea de reconciliación con el servicio recuperado | El enlace ya falla desde la confirmación. La tarea retira el objeto anterior y conserva todo objeto vigente |

Para el control de contraste y composición final, aplicar `impeccable` a los estados de ambas vistas. Consultar el [contrato HTTP](contracts/event-cover-http.md) para códigos de estado y el [modelo de datos](data-model.md) para las transiciones.

## Transporte en el entorno de pruebas

La prueba local de Playwright subió un PNG válido de 5 000 000 bytes al PUT de portada, lo descargó con un GET anónimo y comprobó la igualdad de los bytes. Una carga de 5 000 001 bytes devolvió 413.

En `http://localhost:3000/`, con Next en desarrollo y Supabase local, el GET de gestión, el PUT de portada y el GET anónimo devolvieron 200. El PNG descargado coincidió byte por byte con los 5 000 000 bytes subidos. Su SHA-256 fue `925132edfda64cca797e74851d2ca8329f71ba57ad7d6d6f3a0e5fb4781ce767`. El evento y su archivo se retiraron al terminar.

## Transporte en Vercel

En Vercel, el límite predeterminado es de 4,5 MB. La opción de 20 MiB para peticiones entrantes requiere Node.js con Fluid Compute, memoria Performance de 4 GB y `VERCEL_SUPPORT_LARGE_REQUEST_BODY=1` en el entorno de prueba. El GET transmite la respuesta como stream, que Vercel admite para entregas superiores al límite de las respuestas almacenadas en búfer. [Límite de solicitudes en Vercel](https://vercel.com/changelog/vercel-functions-now-support-request-bodies-up-to-20mib) · [Streaming de respuestas en Vercel](https://vercel.com/kb/guide/how-to-bypass-vercel-body-size-limit-serverless-functions)

La comprobación de ida y vuelta en una vista previa de Vercel queda pendiente. Usar una vista previa de la rama vinculada a una instancia de Supabase de prueba con la migración de portadas y la credencial privada configuradas.
