import { randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const productionHost = "imkqxllquurvkjuewelb.supabase.co";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const samples = [
  { title: "Festival Horizonte", description: "Una jornada para descubrir música, arte y nuevas ideas.", venue: "Centro Cultural San Martín", capacity: 180 },
  { title: "Noche de Jazz", description: "Una noche de música en vivo y encuentro alrededor del jazz.", venue: "Bebop Club", capacity: 120 },
  { title: "Encuentro de Diseño", description: "Charlas y actividades para compartir procesos y proyectos de diseño.", venue: "Usina del Arte", capacity: 220 },
  { title: "Feria Sabores de Buenos Aires", description: "Un recorrido por propuestas gastronómicas de la ciudad.", venue: "La Rural", capacity: 300 },
  { title: "Ciclo de Cine Independiente", description: "Proyecciones y conversaciones sobre cine independiente.", venue: "Cine Gaumont", capacity: 160 },
  { title: "Concierto al Aire Libre", description: "Una tarde de música en vivo para compartir al aire libre.", venue: "Parque Centenario", capacity: 250 },
];

function assertProductionConfiguration() {
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en .env.local.");
  }
  let hostname;
  try {
    hostname = new URL(supabaseUrl).hostname;
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL no es una URL válida.");
  }
  if (hostname !== productionHost) {
    throw new Error("El seeder solo puede ejecutarse contra el proyecto Supabase de producción esperado.");
  }
}

function makeEvents(ownerId) {
  const days = new Set();
  while (days.size < samples.length) days.add(randomInt(31, 365));
  const eventDays = [...days];
  return samples.map((sample, index) => {
    const localHourUtc = [21, 22, 23, 0, 1][randomInt(0, 5)];
    const startsAt = new Date(Date.UTC(2027, 0, 1 + eventDays[index], localHourUtc));
    const capacity = sample.capacity;
    return {
      owner_id: ownerId,
      title: sample.title,
      description: sample.description,
      starts_at: startsAt.toISOString(),
      time_zone: "America/Argentina/Buenos_Aires",
      registration_closes_at: new Date(startsAt.getTime() - 4 * 60 * 60 * 1000).toISOString(),
      check_in_opens_at: new Date(startsAt.getTime() - 2 * 60 * 60 * 1000).toISOString(),
      check_in_closes_at: new Date(startsAt.getTime() + 4 * 60 * 60 * 1000).toISOString(),
      max_capacity: capacity,
      status: "draft",
      ticketCapacity: capacity,
    };
  });
}

async function main() {
  assertProductionConfiguration();
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: existingEvents, error: readError } = await supabase
    .from("events")
    .select("id, owner_id");
  if (readError) throw new Error("No se pudieron consultar los eventos de producción.");
  if (!existingEvents?.length && !process.env.SEED_OWNER_ID) {
    throw new Error("No hay eventos para determinar el organizador. Definí SEED_OWNER_ID para inicializar desde cero.");
  }
  const ownerIds = new Set((existingEvents ?? []).map(({ owner_id }) => owner_id));
  if (ownerIds.size > 1) {
    throw new Error("Hay eventos de más de un organizador; el reset se canceló sin borrar datos.");
  }
  const ownerId = ownerIds.values().next().value ?? process.env.SEED_OWNER_ID;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ownerId)) {
    throw new Error("El identificador del organizador no es válido.");
  }

  const { count: issuedTickets, error: ticketsError } = await supabase
    .from("tickets")
    .select("id", { count: "exact", head: true });
  if (ticketsError) throw new Error("No se pudo verificar si existen entradas emitidas.");
  if ((issuedTickets ?? 0) > 0) {
    throw new Error("Hay entradas emitidas. El reset se canceló para proteger ventas existentes.");
  }

  const eventIds = (existingEvents ?? []).map(({ id }) => id);
  if (eventIds.length) {
    const { error: deleteError } = await supabase.from("events").delete().in("id", eventIds);
    if (deleteError) throw new Error("No se pudieron eliminar los eventos existentes; la base pudo rechazar el borrado.");
  }

  const drafts = makeEvents(ownerId);
  const { data: createdEvents, error: createError } = await supabase
    .from("events")
    .insert(drafts.map(({ ticketCapacity: _ticketCapacity, ...event }) => event))
    .select("id, title");
  if (createError || !createdEvents || createdEvents.length !== samples.length) {
    throw new Error("No se pudieron crear los seis eventos. Volvé a ejecutar el seeder para reintentar el reset.");
  }

  const ticketTypes = createdEvents.map((event, index) => ({
    event_id: event.id,
    name: "General",
    max_capacity: drafts[index].ticketCapacity,
  }));
  const { error: ticketTypeError } = await supabase.from("ticket_types").insert(ticketTypes);
  if (ticketTypeError) {
    throw new Error("Los eventos quedaron en borrador porque no se pudieron crear sus tipos de entrada. Volvé a ejecutar el seeder.");
  }

  const { error: publishError } = await supabase
    .from("events")
    .update({ status: "published" })
    .in("id", createdEvents.map(({ id }) => id));
  if (publishError) {
    throw new Error("Los eventos y sus entradas se crearon, pero no se pudieron publicar. Volvé a ejecutar el seeder.");
  }

  console.log(`Se crearon ${createdEvents.length} eventos publicados con inscripción abierta en producción.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "No se pudo completar el seed de producción.");
  process.exitCode = 1;
});
