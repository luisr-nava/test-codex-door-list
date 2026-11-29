# Arquitectura

## Stack

- Next.js `16.4.6` con App Router y TypeScript estricto.
- React `19.3.1` y `react-dom`.
- Tailwind CSS `4.3.5` mediante PostCSS; estilos globales en `app/globals.css`.
- Supabase JS `2.119.2` para autenticación, consultas y RPC.
- Supabase/PostgreSQL para persistencia, RLS, constraints y funciones SQL.
- Sharp `0.35.5` para validar portadas en el runtime Node.
- Recharts está declarado como dependencia, pero no se usa en los módulos
  inspeccionados.

## Estructura y responsabilidades

- `app/layout.tsx`: layout raíz, idioma `es` y metadatos.
- `app/page.tsx`: landing pública; lista eventos mediante la RPC pública que
  centraliza la regla de registro abierto.
- `app/organizador/page.tsx`: cliente principal del panel del organizador.
  Gestiona sesión, CRUD de eventos y tipos de entrada, cálculo de aforo y
  enlaces públicos.
- `app/dashboard/page.tsx` y `app/(dashboard)/dashboard/[eventId]/page.tsx`:
  panel privado de consulta de eventos, aforo por tipo de entrada, evolución
  diaria, asistentes y exportación CSV.
- `app/api/events/[eventId]/daily-registrations/route.ts`: endpoint autenticado
  para la serie diaria de registros del organizador.
- `app/eventos/[eventId]/registro/page.tsx`: página pública de registro; valida
  el UUID, carga los datos mediante servidor y muestra el evento.
- `app/eventos/[eventId]/registro/registration-form.tsx`: formulario cliente;
  selecciona entrada, muestra disponibilidad y procesa estados de éxito/error.
- `app/api/events/[eventId]/register/route.ts`: API pública de registro; valida
  JSON camelCase, traduce códigos de negocio a HTTP y refresca disponibilidades.
- `app/eventos/[eventId]/registro/not-found.tsx`: pantalla para eventos
  inexistentes, no publicados o fuera de fecha.
- `app/entradas/[code]/page.tsx`: página pública de una entrada emitida;
  consulta por código secreto y renderiza sus datos, estado y QR.
- `lib/supabase/client.ts`: cliente Supabase para componentes cliente, usando
  variables públicas de entorno.
- `lib/supabase/server.ts`: cliente Supabase sin persistencia de sesión para
  código servidor.
- `lib/types.ts`: tipos de dominio y contratos compartidos entre UI, API y
  correo.
- `lib/date-time.ts` formatea fechas en la zona del evento y resuelve horarios locales a instantes UTC. El panel pide elegir una ocurrencia cuando un horario se repite por un cambio de huso.
- `lib/export/attendees-csv.ts`: filtra tickets vendibles y genera el CSV de
  asistentes con BOM UTF-8 y escape compatible con Excel.
- `lib/supabase/mappers.ts`: traducción entre modelos de dominio en `camelCase`
  y filas o payloads de persistencia en `snake_case`.
- `lib/registrations/data.ts`: acceso servidor a las RPC públicas y validación
  básica de la respuesta.
- `lib/tickets/email.ts`: genera el QR PNG e invoca la API de Resend para enviar
  la entrada por correo con la imagen embebida.
- `supabase/migrations/`: evolución del esquema, restricciones, funciones y
  políticas RLS.
- `next.config.ts`: directorio de compilación aislado para las pruebas E2E.
- `tsconfig.json`: alias `@/*`, JSX React, resolución bundler y modo estricto.

## Flujo de alto nivel

La landing y el registro público consultan RPC que usan el cierre explícito de
cada evento. El panel en `/organizador` autentica al
organizador con Supabase Auth y consulta directamente `events` y `ticket_types`.
El formulario público usa la API de registro para leer disponibilidad, crear el
registro y emitir una entrada. PostgreSQL conserva la validación final de
vigencia, disponibilidad y unicidad, y valida el calendario y el cupo al publicar.
Tras emitirla, el Route Handler obtiene la entrada
por su código secreto y envía un email con QR inline mediante Resend. La entrada
pública se consulta exclusivamente por su código secreto.

## Portadas de eventos

El editor de eventos guardados usa `/api/events/[eventId]/cover` con sesión verificada
y `If-Match` para las escrituras. El servidor valida los bytes de JPEG, PNG y WebP
estáticos de hasta 5 000 000 bytes. Sube cada archivo a una clave nueva del bucket
privado y confirma la revisión con una RPC que bloquea el evento.

La cartelera y el registro cargan la imagen por separado en `/portadas/[coverToken]`.
El handler verifica la vigencia y el cierre explícito en cada GET y transmite el
objeto validado con `Cache-Control: no-store`. El marcador conserva el espacio
durante la carga, ante un fallo y en eventos sin portada.

Configurar `SUPABASE_SERVICE_ROLE_KEY` solo en el entorno del servidor. Ejecutar
`node scripts/reconcile-event-covers.mjs` periódicamente con esa variable y
`NEXT_PUBLIC_SUPABASE_URL` para reintentar retiros pendientes y limpiar archivos
que lleguen después del vencimiento de su candidatura. El reconciliador elimina
los bytes mediante la API de Storage.

## Control de acceso por QR

`/scan` ofrece la cámara trasera mediante `qr-scanner` y un ingreso manual del
código de respaldo. El navegador envía el código opaco a
`POST /api/events/[eventId]/check-in` con la sesión del organizador. La RPC
`check_in_ticket` comprueba propiedad del evento, ventana de ingreso y estado de
la entrada antes de marcarla `used` con `checked_in_at`. La decisión usa el reloj
del servidor después de tomar los bloqueos. El panel del evento consulta los
estados de entradas periódicamente para reflejar los ingresos.

La cámara requiere HTTPS en producción o `localhost` en desarrollo. La
generación del QR de la entrada pública sigue utilizando `qrcode` en el servidor.
