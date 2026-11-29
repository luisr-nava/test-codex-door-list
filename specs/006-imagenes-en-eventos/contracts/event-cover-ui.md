# Contrato de interfaz — Portada de evento

## Panel del organizador

En la edición de un evento guardado, mostrar si tiene portada y ofrecer elegir un archivo, escribir una alternativa, guardar el cambio y quitar la portada. El campo informa que si se deja en blanco se usará el título. El selector orienta sobre JPEG, PNG, WebP y el tamaño permitido. El flujo de guardado del evento funciona sin portada. La carga carece de paso de recorte.

Durante la escritura, indicar el progreso y evitar envíos duplicados. Ante un error, conservar el estado confirmado y mostrar un mensaje en español que indique si corresponde elegir otro archivo, volver a intentar o recargar los cambios. El organizador puede guardar una corrección de texto sin enviar archivo.

## Cartelera

La fecha, el título y la sede se agrupan antes de la portada. Cada tarjeta conserva el mismo alto para los mismos datos con cualquier proporción de imagen o marcador. El título, la sede y la disponibilidad son legibles completos y la acción «Ver opciones de entrada», cuando corresponde, queda al final. Si la ficha ofrece acceso al registro, puede mostrar un extracto de la descripción. La descripción completa se conserva en el registro. La cuadrícula de escritorio conserva las columnas vacías con uno o dos eventos.

## Registro público

El nombre, la fecha y la sede preceden a la portada. La información y el formulario ocupan dos columnas en escritorio. En móvil se presentan en una columna y un enlace visible «Ir al formulario» lleva a la sección del formulario. La llegada por teclado sitúa al usuario en el encabezado del formulario o en su primer control aplicable.

La disponibilidad junto a la ficha refleja el mismo estado que el formulario. Si el registro cierra o se confirma que todas las entradas están agotadas, se muestra el estado y un enlace para volver a eventos. Si todavía quedan entradas, se conservan el nombre y el correo al cambiar de tipo. Si el correo ya tiene una reserva, se indica cómo buscar el email de confirmación.

## Portada compartida

El contenedor 16:9 se dimensiona antes de iniciar la carga. Su ancho es fluido hasta 30 rem. La imagen se centra completa, proporcional y sobre superficie neutra. Mientras carga, falta o falla, el marcador es visible dentro de las mismas dimensiones y permanece fuera del árbol de accesibilidad. La portada cargada expone su alternativa como imagen. El marcador evita el icono nativo de imagen rota.

A 375 px y a 1440 px, verificar contraste de 4,5:1 en los textos principales y de reserva, foco visible y controles de reserva de al menos 2,75 rem de alto. Validar según [DESIGN.md](../../../DESIGN.md) y [PRODUCT.md](../../../PRODUCT.md).
