# Plan de implementación — Imágenes en eventos

**Rama** `006-imagenes-en-eventos` · **Fecha** 2026-11-28 · **Especificación** [spec.md](spec.md)

## Resumen

Agregar una portada opcional a eventos propios, con gestión desde el panel y una presentación compartida en la cartelera y el registro público. Supabase Storage conserva los archivos en privado. La aplicación confirma cada cambio de portada en PostgreSQL y entrega la imagen únicamente mientras el enlace corresponde a una portada pública vigente.

## Contexto técnico

| Aspecto | Decisión |
|---|---|
| Lenguaje y plataforma | TypeScript estricto, Next.js 16.4.6 App Router en Node.js, React 19.3.1 y navegadores de escritorio y móviles |
| Dependencias | Supabase JS 2.119.2, Tailwind CSS 4 y Playwright existentes. Sharp como dependencia directa propuesta para la decodificación en servidor |
| Persistencia | PostgreSQL, bucket privado de Supabase Storage y una migración versionada |
| Verificación | `npm run lint`, `npm run test`, `npm run test:e2e` con Supabase local, revisión visual con `impeccable` |
| Rendimiento | Área 16:9 hasta 30 rem y 0 px de desplazamiento atribuible a la portada. Descarga independiente de las lecturas del evento y de la reserva |
| Límites | JPEG, PNG y WebP estáticos hasta 5 000 000 bytes inclusive. Confirmar capacidad de transporte en hosting con un archivo válido al límite |
| Alcance | Una portada vigente por evento. Panel del organizador, dos vistas públicas y enlace directo |

## Constitución

| Principio | Evaluación antes y después del diseño |
|---|---|
| I. Especificación y migraciones | Cumple. FR-001 a FR-010 guían el cambio. La tabla, el bucket y las RPC se incorporan con una migración nueva y RLS |
| II. Calendario por evento | [007 · Calendario por evento](../007-calendario-por-evento/spec.md) integrada y verificada localmente. La entrega pública reutilizará la visibilidad por evento con zona y cierre explícitos |
| III. Identidad y reservas | Cumple en el alcance. La portada no participa de la reserva, de la identidad de los asistentes ni de la emisión |
| IV. Aforo verificable | [008 · Publicación con cupo](../008-publicacion-con-cupo/spec.md) integrada y verificada localmente. SC-006 compara un evento de capacidad 1 antes y después de agotar su único cupo, con y sin portada |
| V. Acceso, roles y auditoría | Cumple en el alcance. El enlace usa 256 bits de entropía, la escritura comprueba permiso de edición y el GET devuelve exclusivamente bytes de imagen y sus encabezados |

La migración de portadas debe ordenarse después de `20261128000002` y `20261128000003`. Al extender las RPC, partir de las definiciones integradas y conservar sus reglas de calendario y disponibilidad. La visibilidad de la portada se determina con la unión de las dos vistas públicas.

## Diseño por etapas

1. **Persistencia y autorización.** Crear bucket privado y persistencia de portada y revisión. Las RPC públicas de eventos entregan únicamente metadatos de la portada vigente. El GET binario resuelve su token mediante el mismo predicado de visibilidad.
2. **Gestión de portada.** Incorporar lectura, reemplazo, edición de texto y eliminación en el panel de un evento guardado. Validar antes de subir. Confirmar la revisión y la propiedad en la transacción de activación. Retirar objetos con Storage y reconciliar fallos de limpieza.
3. **Cartelera y registro.** Componer el área de portada compartida. Priorizar fecha y reserva, aplicar el tratamiento visual de `DESIGN.md` y habilitar navegación directa al formulario en móvil.
4. **Verificación y documentación.** Probar permisos, retirada de enlaces, sustituciones fallidas y concurrentes, formatos, layout y paridad de reservas. Al implementar, actualizar la documentación de arquitectura, base de datos y estado del proyecto aplicable.

## Estructura

```text
specs/006-imagenes-en-eventos/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── contracts/
│   ├── event-cover-http.md
│   └── event-cover-ui.md
└── quickstart.md
```

```text
app/
├── page.tsx
├── organizador/
├── eventos/[eventId]/registro/
├── portadas/[coverToken]/route.ts
└── api/events/[eventId]/cover/route.ts
components/event-cover.tsx
lib/
├── event-covers/
├── registrations/data.ts
├── supabase/
└── types.ts
supabase/migrations/
scripts/
tests/e2e/
```

Reutilizar las rutas, tipos, validadores de contratos y runner existentes. Mantener en servidor los privilegios de Storage, las consultas públicas y la validación del archivo. El panel y el estado visual de carga requieren ejecución en cliente.

## Complejidad

El bucket privado y la lectura por solicitud son necesarios para revocar enlaces de inmediato. La revisión por evento y el retiro posterior a la confirmación protegen cambios concurrentes y permiten recuperarse de fallos entre Storage y PostgreSQL. Los detalles se documentan en [investigación](research.md) y [modelo de datos](data-model.md).
