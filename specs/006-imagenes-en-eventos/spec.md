# Especificación de la Feature 006 — Imágenes en eventos

**Rama** `006-imagenes-en-eventos`

**Fecha** 2026-11-28

**Estado** Diseño preparado. Prerrequisitos de calendario y publicación implementados y verificados en Supabase local.

**Objetivo** Que quien consulta «Próximos eventos» pueda distinguir eventos de un vistazo y reconocer el mismo evento al abrir su página de registro. El organizador puede elegir una portada para identificar su evento, y la reserva sigue siendo fácil de encontrar.

## Clarifications

### Session 2026-11-28

- Q: ¿Qué formatos de imagen y qué tamaño máximo por archivo debe aceptar la carga de portadas? → A: JPEG, PNG y WebP estáticos, hasta 5 MB por archivo. No se admiten imágenes animadas.
- Q: ¿Puede el organizador editar el texto alternativo de una portada guardada sin volver a subir la imagen? → A: Sí. Puede editarlo o borrarlo. Si lo borra, se usa el título vigente.
- Q: ¿Cómo debe verse una portada que no tiene proporción 16:9 en la cartelera y en la página de registro? → A: Se muestra completa, con fondo neutro en el espacio sobrante.
- Q: ¿Cuándo debe funcionar el enlace directo a una portada para alguien que no inició sesión? → A: Solo mientras sea la portada vigente de un evento visible en la cartelera o en el registro público.

## Escenarios de usuario y pruebas

### Historia 1 — Agregar una portada al evento (P1)

Como organizador, quiero subir una portada opcional para identificar mi evento en la cartelera y en su página de registro.

**Prioridad** La primera portada permite presentar el evento en los dos puntos de contacto públicos.

**Prueba independiente** Subir una portada a un evento propio, guardar y abrir ambas vistas públicas de ese evento cuando esté publicado.

1. **Dado** un evento propio que ya aparece en la cartelera, **cuando** guardo una portada con texto alternativo, **entonces** la cartelera y el registro muestran esa portada y exponen el texto que escribí al lector de pantalla.
2. **Dado** un evento propio, **cuando** guardo una portada y dejo el texto alternativo en blanco, **entonces** ambas vistas exponen el título del evento como texto alternativo.
3. **Dado** un evento que cumple las condiciones vigentes de publicación, **cuando** lo guardo o publico sin portada, **entonces** puedo completar la operación y su presencia pública sigue las reglas vigentes.
4. **Dado** un evento que puedo editar, **cuando** subo un JPEG, PNG o WebP estático de 5 MB o menos, **entonces** el archivo pasa la validación de formato y tamaño. Si supera ese límite, está animado o usa otro formato, se rechaza y recibo un aviso en español para elegir otra imagen.

### Historia 2 — Distinguir eventos y llegar a la reserva (P1)

Como persona que reserva, quiero reconocer el evento y localizar su fecha y la acción de reserva aunque la portada tarde en cargar o falte.

**Prioridad** La portada ayuda a decidir qué evento abrir. La información del evento y la reserva siguen siendo las prioridades de lectura.

**Prueba independiente** Abrir la cartelera con eventos que incluyan imágenes horizontales, verticales y cuadradas, un evento sin portada y otro cuya portada falle. Abrir el registro de esos eventos a 375 px y 1440 px.

1. **Dadas** portadas con proporciones de origen distintas, **cuando** aparecen en la cartelera, **entonces** todas se ven completas y centradas en el área 16:9, conservan sus proporciones de origen y dejan intacta la altura que tendría cada tarjeta con el marcador. Un fondo neutro ocupa el espacio sobrante.
2. **Dada** una portada que tarda en cargar, **cuando** consulto la cartelera o el registro, **entonces** el área de portada ya tiene su tamaño definitivo y la llegada de la imagen no desplaza el contenido.
3. **Dado** un evento sin portada o cuya imagen falla, **cuando** lo consulto en cualquiera de las dos vistas, **entonces** veo un marcador de la misma proporción y puedo leer los datos y usar el flujo de reserva según la disponibilidad del evento.
4. **Dadas** imágenes claras, oscuras y con mucho detalle, **cuando** consulto el evento, **entonces** el título, la fecha, la sede y la acción de reserva mantienen su jerarquía y el contraste definido en los criterios de éxito.
5. **Dado** un evento que admite reservas, **cuando** accedo desde la cartelera, **entonces** llego al registro del mismo evento. En móvil puedo saltar directamente al formulario desde el enlace de la página de registro.

### Historia 3 — Actualizar una portada o quitarla (P2)

Como organizador, quiero reemplazar o quitar la portada de mi evento y poder corregir su texto alternativo sin volver a subir la imagen.

**Prioridad** Mantener la imagen y su descripción actualizadas en la publicación.

**Prueba independiente** Partir de un evento propio publicado con portada y comprobar ambas vistas públicas después de editar y borrar su texto alternativo, reemplazar la imagen y quitarla.

1. **Dado** un evento propio con portada, **cuando** guardo un reemplazo, **entonces** la siguiente consulta de ambas vistas muestra la nueva portada con su texto alternativo correspondiente.
2. **Dado** un evento propio con portada, **cuando** la quito, **entonces** la siguiente consulta de ambas vistas muestra el marcador y deja de mostrar la imagen y su texto alternativo.
3. **Dado** un evento propio con portada, **cuando** falla el reemplazo, **entonces** recibo un aviso en español y la portada guardada sigue visible en ambas vistas.
4. **Dado** un evento que no puedo editar, **cuando** intento agregar, reemplazar o quitar su portada o editar su texto alternativo, **entonces** la operación se rechaza y la portada y su texto alternativo guardados se conservan.
5. **Dado** un evento propio con portada, **cuando** edito su texto alternativo sin subir una imagen, **entonces** ambas vistas públicas mantienen la misma imagen y exponen el texto actualizado. Si borro el texto y guardo, ambas exponen el título vigente.

6. **Dada** una portada vigente de un evento visible en la cartelera o en el registro público, **cuando** alguien abre su enlace directo sin iniciar sesión, **entonces** recibe la imagen. Si el organizador reemplaza o quita la portada, o el evento deja de ser visible en ambas vistas, una nueva solicitud anónima al enlace anterior no entrega la imagen.

### Casos límite

- Los eventos existentes sin portada usan el mismo marcador que un evento nuevo sin portada.
- Una solicitud anónima al enlace directo de la portada de un evento que sigue en borrador no entrega la imagen.
- Una imagen inválida o una carga interrumpida genera un aviso que indica si corresponde probar con otra imagen o volver a intentar. El evento conserva la última portada guardada o el marcador si todavía no tenía portada.
- Un texto alternativo formado solo por espacios se considera en blanco. Si se usa el título como alternativa, el texto refleja el título vigente del evento.

## Requisitos

### Requisitos funcionales

- **FR-001** — Quien tenga permiso vigente para editar un evento puede agregar, reemplazar o quitar su única portada. La portada es opcional al guardar y publicar.
- **FR-002** — La cartelera «Próximos eventos» y la página de registro muestran la portada vigente de cada evento que ya sea visible en la vista respectiva. Agregar, reemplazar o quitar una portada conserva las reglas de visibilidad del evento.
- **FR-003** — Quien tenga permiso para editar el evento puede escribir el texto alternativo al cargar o reemplazar la portada, y puede editarlo o borrarlo sin volver a subir la imagen. Las dos vistas públicas exponen ese texto si se proporcionó o el título vigente del evento si el campo quedó en blanco.
- **FR-004** — Las portadas públicas mantienen un área 16:9 de hasta 30 rem. La imagen se muestra completa y centrada, conserva sus proporciones y deja un fondo neutro del sistema de diseño en el espacio sobrante. El organizador guarda la imagen sin un paso de recorte. El área se reserva desde que aparece la tarjeta o la información del evento y mantiene sus dimensiones durante la carga, la ausencia y el fallo de la imagen.
- **FR-005** — En ausencia, carga o fallo, ambas vistas muestran un marcador visible sobre una superficie neutra del sistema de diseño. El marcador ocupa el área reservada, sin icono de imagen rota ni anuncio como portada del evento para lectores de pantalla.
- **FR-006** — La cartelera permite reconocer y comparar eventos por su portada y conserva la fecha como dato prioritario y la acción de reserva al final de la tarjeta. En el registro, el nombre, la fecha y la sede preceden a la portada. El formulario conserva el tratamiento sobrio de `DESIGN.md` y en móvil dispone de un enlace para llegar directamente a él.
- **FR-007** — Una carga fallida conserva el estado guardado de la portada y su texto alternativo. El organizador recibe un aviso en español que indica cómo continuar.
- **FR-008** — Agregar, reemplazar, editar o quitar una portada conserva, para el mismo evento y las mismas condiciones, los resultados de disponibilidad, reserva y emisión de entradas. La publicación y la visibilidad pública se rigen por los prerrequisitos de esta feature.
- **FR-009** — La carga acepta archivos JPEG, PNG y WebP estáticos de hasta 5 MB (5 000 000 bytes) por archivo. Rechaza imágenes animadas, archivos de otros formatos y archivos que superan el límite.
- **FR-010** — Una solicitud sin iniciar sesión al enlace directo de una portada puede obtener la imagen únicamente si sigue siendo la portada vigente de un evento visible en al menos una de las dos vistas públicas. La regla se aplica también a los enlaces emitidos antes de reemplazar la portada, quitarla o retirar el evento de ambas vistas.

### Entidades del dominio

- **Event** — Evento gestionado por el organizador. Puede tener una portada vigente que lo identifica en la cartelera y en su registro público.
- **Portada del evento** — Imagen opcional asociada a un evento, con texto alternativo propio o derivado del título del evento.

## Criterios de éxito

### Resultados medibles

- **SC-001** — A 375 px y 1440 px, el 100 % de las portadas horizontales, verticales y cuadradas de la muestra se muestran completas, centradas y sin deformación en un área 16:9 con ancho máximo de 30 rem y fondo neutro en el espacio sobrante. En la cartelera, una tarjeta con los mismos datos mide lo mismo con cualquiera de esas imágenes o con el marcador.
- **SC-002** — En ambas vistas y a ambos anchos, retrasar la imagen al menos 3 segundos o provocar un fallo produce 0 px de desplazamiento atribuible a la portada en el contenido ya visible. El marcador es visible durante la espera, ante un fallo y para eventos sin imagen.
- **SC-003** — Con imágenes claras, oscuras y de alto detalle, el título, la fecha, la sede y el texto de la acción de reserva, donde corresponda, son legibles completos, sin solapamientos y con contraste mínimo de 4,5:1 frente al fondo en todos sus puntos, también si se ubican sobre la portada.
- **SC-004** — A 375 px, ambas vistas públicas se leen en una sola columna sin desplazamiento horizontal y el enlace al formulario permite llegar a él. A 1440 px, la cartelera usa una cuadrícula de tarjetas y conserva las columnas vacías cuando hay uno o dos eventos. El registro dispone la información y el formulario en dos columnas. En ambos anchos, los controles de reserva tienen al menos 2,75 rem de alto y muestran el foco al navegar con teclado.
- **SC-005** — Al probar un evento con texto alternativo escrito y otro sin él, el lector de pantalla recibe el texto esperado para el 100 % de las portadas en la cartelera y en el registro.
- **SC-006** — Para el mismo evento y las mismas condiciones de reserva, los resultados de disponibilidad, registro y emisión de entradas coinciden al probar con portada y con marcador, tanto con cupo disponible como con cupo agotado.

## Supuestos y restricciones

- Las imágenes se almacenan en Supabase Storage, según la restricción del alcance.
- La jerarquía visual, las superficies y los estados siguen [DESIGN.md](../../DESIGN.md). La cartelera admite expresión visual moderada y el registro mantiene la lectura directa y el acceso al formulario que pide [PRODUCT.md](../../PRODUCT.md).
- La revisión visual de la implementación se hará con el skill `impeccable`, aplicando los criterios de aceptación de esta especificación.

## Prerrequisitos de implementación

| Principio | Divergencia en la rama | Resolución y estado |
|---|---|---|
| II · Calendario por evento | La vigencia pública se decidía por el día en Buenos Aires, sin cierre de registro ni ventana de ingreso explícitos. | [007 · Calendario por evento](../007-calendario-por-evento/spec.md). Implementado y verificado localmente. |
| IV · Aforo verificable | La publicación permitía eventos sin un tipo de entrada con cupo desde la migración `20261125000002`. | [008 · Publicación con cupo](../008-publicacion-con-cupo/spec.md). Implementado y verificado localmente. |

Para la portada pública, comprobar dos eventos en zonas horarias distintas. Justo antes del cierre explícito de cada uno, la cartelera, el registro y el enlace de portada funcionan. Desde el instante de cierre, las vistas retiran el evento y una nueva solicitud al enlace responde 404. Comprobar además que un evento con un tipo y una plaza pueda publicarse con o sin portada si cumple los demás requisitos.
