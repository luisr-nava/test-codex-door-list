# Reglas de negocio y flujos

## Organizadores

- El acceso al panel requiere una sesión Supabase; permite iniciar sesión, crear cuenta y cerrar sesión.
- Un organizador solo puede consultar, crear, modificar y eliminar sus propios eventos.
- Un evento tiene título, descripción, lugar, aforo máximo y estado `draft` o `published`. Su calendario incluye inicio, zona horaria IANA, cierre del registro y ventana de ingreso. Los horarios se muestran en la zona del evento.
- El organizador puede editar eventos, administrar sus tipos de entrada y eliminar eventos propios con cero entradas vendidas.
- Si el evento tiene al menos una entrada emitida, PostgreSQL rechaza su eliminación y el panel informa el total exacto. El recuento incluye las entradas usadas y revocadas de todos los tipos. Los registros sin entrada emitida aportan cero.
- Si la emisión se confirma primero durante un intento de eliminación, el evento y la entrada se conservan. Si el borrado se confirma primero, el registro en curso recibe el resultado de evento no disponible.
- El organizador puede consultar en `/dashboard` sus eventos y, para cada uno, los registros confirmados por tipo de entrada y la lista de asistentes. Solo el propietario puede acceder a esos datos.
- El organizador puede descargar los asistentes con tickets `valid` o `used`; los tickets `revoke` no se exportan ni cuentan como vendidos.
- Cada tipo de entrada tiene nombre y capacidad positiva; el nombre es único dentro del evento.
- La suma de capacidades de los tipos de entrada no puede superar el aforo del evento.
- Un tipo de entrada no puede trasladarse a otro evento y el propietario de un evento no puede cambiarse.
- Para publicar o republicar se exige un calendario completo, aforo global restante y al menos un tipo de entrada con plazas disponibles. Los estados históricos se conservan durante la migración. El panel avisa cuando un evento publicado carece de tipos de entrada.
- La landing `/` lista únicamente esos eventos publicados con registro abierto; el panel privado del organizador está en `/organizador`.

## Registro público

- La cartelera y el registro público muestran un evento publicado hasta su cierre de registro exclusivo, aunque se haya agotado el cupo.
- El asistente debe elegir un tipo disponible, informar nombre y email.
- El nombre se recorta y admite entre 1 y 160 caracteres.
- El email se normaliza a minúsculas, se recorta y debe tener formato válido y entre 3 y 320 caracteres.
- Un email solo puede registrarse una vez por evento.
- La confirmación vuelve a comprobar evento, entrada y cupo dentro de PostgreSQL.
- Si una entrada se agota durante el proceso, el formulario refresca las disponibilidades.
- La API de registro devuelve errores como `{ error }`: evento no disponible usa HTTP 404, entrada agotada o email duplicado HTTP 409 y datos inválidos HTTP 400; la interfaz conserva mensajes diferenciados.
- Al confirmar, se emite exactamente una entrada asociada al registro. Su código público tiene 64 caracteres hexadecimales impredecibles y se muestra como QR.
- Tras la emisión, se envía a la dirección registrada un email con el nombre del evento, fecha, lugar y el QR embebido. Un fallo del proveedor de correo no revierte el registro ni la entrada ya confirmados; se informa al asistente para que pueda conservar su entrada desde la pantalla.
- Una entrada puede estar `valid`, `used` o `revoke`. La consulta pública de una entrada solo acepta su código secreto, sin acceso por identificadores secuenciales ni lectura directa de la tabla.
- El organizador autenticado puede ingresar una entrada válida desde la apertura de ingreso inclusive hasta el cierre exclusivo. Si el evento todavía no tiene ventana, el panel requiere configurarla. Un check-in confirmado marca la entrada `used`. Un nuevo intento se informa como entrada usada. Los códigos ajenos, inexistentes o revocados se informan como no encontrados.
- Si no quedan plazas, la página muestra el estado de entradas agotadas.

## Flujos observados

1. El organizador se autentica y carga sus eventos y entradas.
2. Crea o edita un evento y asigna tipos de entrada sin superar el aforo.
3. Publica el evento y abre o copia su enlace de registro mientras siga vigente.
4. El asistente completa el formulario; la Server Action valida y llama a `create_public_registration`.
5. PostgreSQL confirma, emite la entrada y devuelve su código, o devuelve códigos como `EVENT_UNAVAILABLE`, `TICKET_UNAVAILABLE`, `DUPLICATE_EMAIL` o `INVALID_INPUT`.
