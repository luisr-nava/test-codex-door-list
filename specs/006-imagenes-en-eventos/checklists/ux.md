# Lista de revisión de UX y accesibilidad — Imágenes en eventos

**Propósito** Revisar la claridad, la cobertura y la verificabilidad de los requisitos de presentación pública y gestión de portadas.

**Fecha** 2026-11-28

**Feature** [Especificación](../spec.md)

**Responsable de la revisión** Quien revise la especificación marca `[x]` cuando considera satisfecho el criterio de calidad del requisito.

## Claridad y consistencia visual

- [ ] CHK001 ¿La especificación define el área 16:9, el ancho máximo de 30 rem, el centrado y el fondo sobrante para imágenes horizontales, verticales y cuadradas en ambas vistas públicas? [Claridad, Spec §FR-004 y §SC-001]
- [ ] CHK002 ¿La jerarquía exigida para la fecha y la acción de reserva en la cartelera y para el nombre, la fecha, la sede y el formulario en el registro se expresa con posiciones o prioridades verificables? [Medición, Spec §FR-006 y §SC-003]
- [ ] CHK003 ¿Los requisitos de una columna y cuadrícula, del registro en dos columnas y de las columnas vacías cuando hay uno o dos eventos son coherentes con el punto de quiebre del sistema visual? [Consistencia, Spec §SC-004] [DESIGN.md](../../../DESIGN.md)
- [ ] CHK004 ¿La especificación distingue los estados de espera, ausencia y fallo de la portada pública y fija un criterio medible para el desplazamiento del contenido al pasar entre ellos? [Medición, Spec §FR-004, §FR-005 y §SC-002]
- [ ] CHK005 ¿Los requisitos visuales de la edición aclaran cómo distinguir la portada guardada, un archivo seleccionado que aún no se guardó y un estado sin portada? [Completitud, Spec §FR-001 y §Historia 3] [Gap]

## Accesibilidad y criterios de aceptación

- [ ] CHK006 ¿La especificación indica qué texto alternativo corresponde en ambas vistas cuando se escribe una descripción, se borra, contiene solo espacios o se cambia el título usado como alternativa? [Cobertura, Spec §FR-003, §Casos límite y §SC-005]
- [ ] CHK007 ¿Los requisitos distinguen la información que recibe el lector de pantalla para una portada disponible y para el marcador de espera, ausencia o fallo? [Claridad, Spec §FR-003 y §FR-005]
- [ ] CHK008 ¿El criterio de contraste identifica los textos cubiertos, el mínimo de 4,5:1 y los tipos de imagen que pueden afectar su legibilidad? [Medición, Spec §SC-003]
- [ ] CHK009 ¿Los requisitos del formulario de edición cubren etiquetas accesibles, orden de foco y operación por teclado de los controles para elegir, reemplazar o quitar la portada y editar su texto alternativo? [Cobertura, Spec §FR-001 y §FR-003] [Gap]
- [ ] CHK010 ¿La especificación establece cómo se comunican con texto y al lector de pantalla la subida en curso, el guardado y los errores, y cómo se asocia cada mensaje al control que corresponda? [Cobertura, Spec §FR-007 y §Historia 1] [Gap]
- [ ] CHK011 ¿Los requisitos del enlace móvil al formulario y los controles de reserva definen un destino de foco, un indicador visible y las áreas táctiles a las que corresponde el mínimo de 2,75 rem? [Verificabilidad, Spec §FR-006 y §SC-004] [Gap]

## Cobertura de la selección y validación de archivos

- [ ] CHK012 ¿Los requisitos de entrada y sus criterios de aceptación coinciden en JPEG, PNG y WebP estáticos y definen el resultado para un archivo de 5 000 000 bytes y uno que supera el límite por un byte? [Consistencia, Spec §FR-009 y §Historia 1]
- [ ] CHK013 ¿La especificación distingue una imagen animada en un formato admitido, un formato no admitido y un archivo ilegible o vacío, con un resultado definido para cada caso? [Cobertura, Spec §FR-007, §FR-009 y §Casos límite] [Gap]
- [ ] CHK014 ¿Queda definido si los archivos válidos por formato y peso tienen límites adicionales de dimensiones o proporción, y qué aviso corresponde si exceden un límite aplicable? [Claridad, Spec §FR-004 y §FR-009] [Gap]
- [ ] CHK015 ¿Los requisitos indican cuándo se informan los formatos y el límite de peso, y qué aviso en español corresponde para elegir otro archivo o reintentar con el mismo? [Completitud, Spec §FR-007, §FR-009 y §Casos límite] [Gap]
- [ ] CHK016 ¿La especificación cubre la primera subida, el guardado o publicación sin portada y la cancelación de una selección pendiente, identificando en cada caso qué queda guardado? [Cobertura, Spec §FR-001 y §Historia 1] [Gap]

## Casos límite y recuperación

- [ ] CHK017 ¿Los requisitos de fallo distinguen la primera subida y el reemplazo, y precisan qué portada, texto alternativo o marcador debe conservarse en cada caso? [Cobertura, Spec §FR-007, §Historia 3 y §Casos límite]
- [ ] CHK018 ¿La especificación define cómo se recupera el organizador de una subida interrumpida y qué pasa con la selección y el texto alternativo que tenía pendientes al reintentar? [Cobertura, Spec §FR-007 y §Casos límite] [Gap]
- [ ] CHK019 ¿Los requisitos fijan qué portada y texto alternativo quedan guardados si se envía dos veces el cambio o se selecciona otro archivo durante una subida pendiente? [Cobertura, Spec §FR-001 y §FR-007] [Gap]
- [ ] CHK020 ¿La especificación distingue los resultados de reemplazar, quitar y editar solo el texto alternativo, e indica cuándo debe reflejarse cada cambio en ambas vistas públicas? [Consistencia, Spec §FR-002, §FR-003 y §Historia 3]
- [ ] CHK021 ¿La regla de acceso anónimo al enlace directo cubre borradores, enlaces de portadas quitadas o reemplazadas y eventos retirados de ambas vistas públicas? [Cobertura, Spec §FR-010, §Historia 3 y §Casos límite]
- [ ] CHK022 ¿Los requisitos y escenarios coinciden en qué permiso se exige para subir, reemplazar, quitar o editar el texto alternativo y qué estado se conserva ante un rechazo? [Consistencia, Spec §FR-001, §FR-003 y §Historia 3]

## Notas

- `[Gap]` señala un aspecto de los requisitos que requiere atención del revisor.
- `$speckit-implement` consulta el estado de las casillas al iniciar. El revisor decide cuándo marcarlas.
- La [lista general de requisitos](requirements.md) se mantiene con `$speckit-specify` y `$speckit-clarify`.
