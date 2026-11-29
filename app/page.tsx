import Link from "next/link";
import { Suspense } from "react";
import { EventCover } from "@/components/event-cover";
import { formatEventDateTime } from "@/lib/date-time";
import { getPublicEvents } from "@/lib/registrations/data";
import type { PublicEventSummary } from "@/lib/types";
import { EventsLoadError } from "./events-load-error";

export const dynamic = "force-dynamic";

function EventsLoading() {
  return (
    <section className="event-detail-card mt-5" aria-live="polite" aria-busy="true">
      <p className="font-medium text-zinc-200">Cargando eventos disponibles…</p>
    </section>
  );
}

function EventsEmpty() {
  return (
    <section className="event-detail-card mt-5 text-center">
      <h2 className="text-2xl font-bold text-white">No hay eventos disponibles por ahora</h2>
      <p className="mx-auto mt-3 max-w-lg leading-7 text-zinc-400">
        Cuando un organizador publique un evento con el registro abierto, aparecerá aquí.
      </p>
    </section>
  );
}

function EventCard({ event }: { event: PublicEventSummary }) {
  const hasAvailabilitySummary = typeof event.availableTicketTypes === "number";
  const hasAvailableTickets = (event.availableTicketTypes ?? 0) > 0;
  const canRegister = hasAvailableTickets || !hasAvailabilitySummary;
  const hasRemainingCapacity = typeof event.remainingCapacity === "number";
  const remainingCapacityLabel = event.remainingCapacity === 1 ? "lugar" : "lugares";
  const availableTicketLabel = hasAvailableTickets
    ? `${event.availableTicketTypes} ${event.availableTicketTypes === 1 ? "tipo de entrada disponible" : "tipos de entrada disponibles"}${hasRemainingCapacity ? ` · ${event.remainingCapacity} ${remainingCapacityLabel}` : ""}`
    : "Sin entradas disponibles en este momento";

  return (
    <article className="mx-auto flex w-full min-w-0 max-w-[30rem] flex-col gap-4 rounded-[1.25rem] border border-white/10 bg-white/[0.055] p-4 sm:p-5">
      <div className="flex min-w-0 flex-col gap-1">
        <time dateTime={event.startsAt} className="font-bold leading-6 text-violet-300 tabular-nums">
          {formatEventDateTime(event.startsAt, event.timeZone, "medium")}
        </time>
        <h2 className="break-words text-2xl font-bold tracking-[-0.02em] text-white">{event.title}</h2>
        <p className="break-words leading-6 text-zinc-200">{event.venue}</p>
      </div>
      <EventCover cover={event.cover} />
      {event.description && (
        <p className={`break-words text-sm leading-6 text-zinc-300 ${canRegister ? "line-clamp-2" : ""}`}>
          {event.description}
        </p>
      )}
      <div className="mt-auto flex flex-col gap-2">
        {hasAvailabilitySummary && (
          <p className={hasAvailableTickets ? "text-sm font-medium leading-6 text-emerald-300" : "text-sm leading-6 text-amber-300"}>
            {availableTicketLabel}
          </p>
        )}
        {canRegister && (
          <Link
            href={`/eventos/${event.id}/registro`}
            aria-label={`Ver opciones de entrada para ${event.title}`}
            className="primary-button inline-flex min-h-11 w-full items-center justify-center text-center"
          >
            Ver opciones de entrada
          </Link>
        )}
      </div>
    </article>
  );
}

async function EventsList() {
  let events: PublicEventSummary[] = [];
  let loadFailed = false;
  try {
    events = await getPublicEvents();
  } catch (error) {
    loadFailed = true;
    console.error("Public events could not be loaded.", error);
  }

  if (loadFailed) return <EventsLoadError />;
  if (!events.length) return <EventsEmpty />;

  return (
    <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 lg:gap-5">
      {events.map((event) => <EventCard key={event.id} event={event} />)}
    </div>
  );
}

export default function Home() {
  return (
    <main className="registration-page min-h-screen px-5 py-8 sm:px-8 sm:py-12">
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-wrap items-center justify-between gap-x-4 border-b border-white/10 pb-3">
          <p className="text-sm font-semibold uppercase tracking-[0.22em] text-violet-300">Door List</p>
          <Link
            href="/organizador"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-zinc-300 underline decoration-white/20 underline-offset-4 transition hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-300"
          >
            Soy organizador
          </Link>
        </header>

        <section aria-labelledby="available-events-title" className="mt-6 sm:mt-8">
          <h1 id="available-events-title" className="text-4xl font-bold leading-tight tracking-[-0.035em] text-white sm:text-5xl">
            Eventos abiertos
          </h1>
          <Suspense fallback={<EventsLoading />}>
            <EventsList />
          </Suspense>
        </section>
      </div>
    </main>
  );
}
