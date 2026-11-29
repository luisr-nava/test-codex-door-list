import { notFound } from "next/navigation";
import { EventCover } from "@/components/event-cover";
import { formatEventDateTime } from "@/lib/date-time";
import { getPublicEventRegistration } from "@/lib/registrations/data";
import { RegistrationForm } from "./registration-form";

export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function PublicRegistrationPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  if (!uuidPattern.test(eventId)) notFound();

  const registration = await getPublicEventRegistration(eventId);
  if (!registration) notFound();

  const { event, ticketTypes } = registration;

  return (
    <main className="registration-page min-h-screen px-5 py-8 sm:px-8 sm:py-12">
      <div className="mx-auto max-w-6xl">
        <header className="border-b border-white/10 pb-3">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-violet-300">Door List</p>
          <p className="mt-1 text-sm text-zinc-400">Registro de asistentes</p>
        </header>

        <RegistrationForm
          key={event.id}
          eventId={event.id}
          eventTitle={event.title}
          initialTicketTypes={ticketTypes}
          eventDetails={<>
            <h1 className="break-words text-4xl font-bold leading-tight tracking-[-0.035em] text-white sm:text-5xl">
              {event.title}
            </h1>

            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-sm text-zinc-400">Fecha y hora</dt>
                <dd className="mt-1 text-pretty font-semibold leading-6 text-zinc-100">
                  <time dateTime={event.startsAt}>{formatEventDateTime(event.startsAt, event.timeZone)}</time>
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-sm text-zinc-400">Lugar</dt>
                <dd className="mt-1 break-words font-semibold leading-6 text-zinc-100">{event.venue}</dd>
              </div>
            </dl>

          </>}
          eventMedia={<>
            <EventCover cover={event.cover} />
            {event.description && <p className="max-w-2xl break-words leading-7 text-zinc-300">{event.description}</p>}
          </>}
        />
      </div>
    </main>
  );
}
