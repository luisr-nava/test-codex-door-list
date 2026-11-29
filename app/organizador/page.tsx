"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import {
  createEventTimeFormatter,
  formatEventDateTime,
  getEventTimeChoices,
  initialEventTimeZone,
  toLocalDateTime,
} from "@/lib/date-time";
import { createSupabaseClient } from "@/lib/supabase/client";
import {
  eventColumns,
  mapEvent,
  mapTicketType,
  toEventRecord,
  toTicketTypeRecord,
} from "@/lib/supabase/mappers";
import type { Event, TicketType } from "@/lib/types";
import { maxEventCoverBytes } from "@/lib/event-covers/limits";
import { EventCoverEditor } from "./event-cover-editor";

const emptyEvent = {
  title: "",
  description: "",
  startsAt: "",
  timeZone: initialEventTimeZone,
  registrationClosesAt: "",
  checkInOpensAt: "",
  checkInClosesAt: "",
  venue: "",
  maxCapacity: "",
  status: "draft" as Event["status"],
};

const calendarFields = [
  { name: "startsAt", label: "Fecha y hora" },
  { name: "registrationClosesAt", label: "Cierre del registro" },
  { name: "checkInOpensAt", label: "Apertura de ingreso" },
  { name: "checkInClosesAt", label: "Cierre de ingreso" },
] as const;

type CalendarField = (typeof calendarFields)[number]["name"];
type TimeChoices = Partial<Record<CalendarField, string>>;
const timeZones = Array.from(new Set([initialEventTimeZone, "UTC", ...Intl.supportedValuesOf("timeZone")])).sort();

function selectedInstant(choices: string[], selected?: string) {
  if (choices.length === 1) return choices[0];
  return selected && choices.includes(selected) ? selected : null;
}

function encodeCoverAltText(text: string) {
  const bytes = new TextEncoder().encode(text);
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function readableError(error: { message: string } | null) {
  if (!error) return "Ocurrió un error inesperado.";
  if (error.message === "EVENT_PUBLICATION_REQUIRES_CAPACITY") {
    return "Para publicar, el evento y al menos un tipo de entrada deben tener cupo disponible. Guardá el borrador y revisá los tipos de entrada.";
  }
  if (error.message === "EVENT_CALENDAR_REQUIRED" || error.message.includes("events_check_in_window_is_valid")) {
    return "Revisá el cierre del registro y la ventana de ingreso. La apertura debe ser anterior al cierre.";
  }
  if (error.message === "EVENT_TIME_ZONE_INVALID") return "Seleccioná una zona horaria válida.";
  if (error.message.includes("combined ticket capacity")) {
    return "El aforo total de los tipos de entrada supera el límite del evento.";
  }
  return "No pudimos completar la operación. Intenta nuevamente.";
}

function readableEventDeletionError(error: { code: string; message: string; details: string | null }) {
  if (error.code === "PT409" && error.message === "EVENT_HAS_SOLD_TICKETS") {
    const soldCount = Number(error.details);
    if (soldCount > 0 && Number.isSafeInteger(soldCount) && String(soldCount) === error.details) {
      const tickets = soldCount === 1 ? "entrada vendida" : "entradas vendidas";
      return `No se puede eliminar el evento porque ya tiene ${soldCount} ${tickets}`;
    }
  }

  return readableError(error);
}

export default function OrganizerPage() {
  const [supabase] = useState(() => createSupabaseClient());
  const [session, setSession] = useState<Session | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [tickets, setTickets] = useState<TicketType[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventForm, setEventForm] = useState(emptyEvent);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverAltText, setCoverAltText] = useState("");
  const [timeChoices, setTimeChoices] = useState<TimeChoices>({});
  const [ticketForm, setTicketForm] = useState({
    id: "",
    name: "",
    maxCapacity: "",
  });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [message, setMessage] = useState("");
  const [ticketMessage, setTicketMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingEventId, setDeletingEventId] = useState<string | null>(null);

  const selectedEvent =
    events.find((event) => event.id === selectedEventId) ?? null;
  const editingEvent =
    events.find((event) => event.id === editingEventId) ?? null;
  const eventFormatter = useMemo(() => createEventTimeFormatter(eventForm.timeZone), [eventForm.timeZone]);
  const { startsAt, registrationClosesAt, checkInOpensAt, checkInClosesAt } = eventForm;
  const calendarChoices = useMemo(() => {
    const choicesFor = (value: string) => eventFormatter && value ? getEventTimeChoices(value, eventFormatter) : [];
    return {
      startsAt: choicesFor(startsAt),
      registrationClosesAt: choicesFor(registrationClosesAt),
      checkInOpensAt: choicesFor(checkInOpensAt),
      checkInClosesAt: choicesFor(checkInClosesAt),
    };
  }, [eventFormatter, startsAt, registrationClosesAt, checkInOpensAt, checkInClosesAt]);
  const publishing = eventForm.status === "published" && editingEvent?.status !== "published";
  const selectedTickets = useMemo(
    () => tickets.filter((ticket) => ticket.eventId === selectedEventId),
    [tickets, selectedEventId],
  );
  const assignedCapacity = selectedTickets.reduce(
    (sum, ticket) => sum + ticket.maxCapacity,
    0,
  );
  const assignedCapacityByEvent = useMemo(() => {
    return tickets.reduce((capacities, ticket) => {
      capacities.set(
        ticket.eventId,
        (capacities.get(ticket.eventId) ?? 0) + ticket.maxCapacity,
      );
      return capacities;
    }, new Map<string, number>());
  }, [tickets]);

  async function loadOrganizerData() {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const { data: eventsData, error: eventsError } = await supabase
      .from("events")
      .select(eventColumns)
      .eq("owner_id", user.id)
      .order("starts_at");

    if (eventsError) {
      setMessage(readableError(eventsError));
      return null;
    }
    const eventIds = (eventsData ?? []).map((event) => event.id);
    const { data: ticketsData, error: ticketsError } = eventIds.length
      ? await supabase
          .from("ticket_types")
          .select("id, event_id, name, max_capacity")
          .in("event_id", eventIds)
          .order("created_at")
      : { data: [], error: null };

    if (ticketsError) {
      setMessage(readableError(ticketsError));
      return null;
    }
    setEvents((eventsData ?? []).map(mapEvent));
    setTickets((ticketsData ?? []).map(mapTicketType));
    return eventIds;
  }

  useEffect(() => {
    async function initialize() {
      const { data } = await supabase.auth.getSession();
      setSession(data.session);
      if (data.session) await loadOrganizerData();
      setLoading(false);
    }
    void initialize();
    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession);
        if (nextSession) void loadOrganizerData();
        else {
          setEvents([]);
          setTickets([]);
          setSelectedEventId(null);
          setEditingEventId(null);
        }
      },
    );
    return () => listener.subscription.unsubscribe();
  }, [supabase]);

  function selectEventForTickets(event: Event) {
    setSelectedEventId(event.id);
    setTicketForm({ id: "", name: "", maxCapacity: "" });
    setTicketMessage("");
  }

  function editEvent(event: Event) {
    const formatter = createEventTimeFormatter(event.timeZone);
    if (!formatter) {
      setMessage("No pudimos interpretar la zona horaria guardada para este evento.");
      return;
    }
    const choices: TimeChoices = {};
    for (const { name } of calendarFields) {
      const instant = event[name];
      if (instant) choices[name] = new Date(instant).toISOString().slice(0, 16) + ":00.000Z";
    }
    setTimeChoices(choices);
    setEditingEventId(event.id);
    setCoverFile(null);
    setCoverAltText("");
    setEventForm({
      title: event.title,
      description: event.description,
      startsAt: toLocalDateTime(event.startsAt, formatter),
      timeZone: event.timeZone,
      registrationClosesAt: toLocalDateTime(event.registrationClosesAt, formatter),
      checkInOpensAt: toLocalDateTime(event.checkInOpensAt, formatter),
      checkInClosesAt: toLocalDateTime(event.checkInClosesAt, formatter),
      venue: event.venue,
      maxCapacity: String(event.maxCapacity),
      status: event.status,
    });
    setMessage("");
  }

  function startNewEvent() {
    setEditingEventId(null);
    setEventForm(emptyEvent);
    setCoverFile(null);
    setCoverAltText("");
    setTimeChoices({});
    setMessage("");
  }

  function changeTimeZone(timeZone: string) {
    const formatter = createEventTimeFormatter(timeZone);
    if (!formatter) return;
    const nextForm = { ...eventForm, timeZone };
    const nextChoices: TimeChoices = {};
    for (const { name } of calendarFields) {
      const instant = selectedInstant(calendarChoices[name], timeChoices[name]);
      if (!instant) continue;
      nextForm[name] = toLocalDateTime(instant, formatter);
      nextChoices[name] = instant;
    }
    setEventForm(nextForm);
    setTimeChoices(nextChoices);
  }

  async function copyRegistrationLink(eventId: string) {
    const url = new URL(
      `/eventos/${eventId}/registro`,
      window.location.origin,
    ).toString();
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Enlace de registro copiado.");
    } catch {
      setMessage(`No pudimos copiar el enlace. Puedes abrirlo en ${url}`);
    }
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    try {
      const result = authMode === "signin"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password });
      if (result.error) setMessage(readableError(result.error));
      else if (authMode === "signup" && !result.data.session) {
        setMessage(
          "Revisa tu correo para confirmar la cuenta y luego inicia sesión.",
        );
      }
    } catch {
      setMessage("No pudimos completar la operación. Intenta nuevamente.");
    } finally {
      setSaving(false);
    }
  }

  async function saveEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingEvent && coverFile && coverFile.size > maxEventCoverBytes) {
      setMessage("Elegí una imagen de hasta 5 MB.");
      return;
    }
    const resolved: Record<CalendarField, string | null> = {
      startsAt: null, registrationClosesAt: null, checkInOpensAt: null, checkInClosesAt: null,
    };
    for (const { name, label } of calendarFields) {
      if (!eventForm[name]) continue;
      const instant = selectedInstant(calendarChoices[name], timeChoices[name]);
      if (!instant) {
        setMessage(calendarChoices[name].length > 1
          ? `Elegí cuál de las dos horas corresponde a «${label}».`
          : `El horario de «${label}» no existe en la zona seleccionada. Elegí otro.`);
        return;
      }
      const saved = editingEvent?.[name];
      resolved[name] = saved && new Date(saved).toISOString().slice(0, 16) === instant.slice(0, 16) ? saved : instant;
    }
    if (!resolved.startsAt) return;
    if (Boolean(resolved.checkInOpensAt) !== Boolean(resolved.checkInClosesAt)
      || (resolved.checkInOpensAt && resolved.checkInClosesAt
        && Date.parse(resolved.checkInOpensAt) >= Date.parse(resolved.checkInClosesAt))) {
      setMessage("Completá la apertura y el cierre de ingreso. La apertura debe ser anterior al cierre.");
      return;
    }
    setSaving(true);
    setMessage("");
    const payload = toEventRecord({
      title: eventForm.title.trim(),
      description: eventForm.description.trim(),
      ...resolved,
      startsAt: resolved.startsAt,
      timeZone: eventForm.timeZone,
      venue: eventForm.venue.trim(),
      maxCapacity: Number(eventForm.maxCapacity),
      status: eventForm.status,
      ownerId: editingEvent ? undefined : session?.user.id,
    });
    try {
      const result = editingEvent
        ? await supabase.from("events").update(payload).eq("id", editingEvent.id)
        : await supabase.from("events").insert(payload).select("id").single();
      if (result.error) {
        setMessage(readableError(result.error));
        return;
      }
      const createdEventId = editingEvent ? null : result.data?.id ?? null;
      if (!editingEvent && !createdEventId) {
        setMessage("El evento pudo guardarse, pero no pudimos recuperar su identificador. Recargá la página antes de volver a intentarlo.");
        return;
      }
      if (createdEventId && coverFile) {
        const { data: { session: currentSession } } = await supabase.auth.getSession();
        if (!currentSession) {
          await loadOrganizerData();
          setEditingEventId(createdEventId);
          setMessage("El evento se creó, pero no pudimos guardar la portada porque la sesión terminó. Volvé a iniciar sesión y elegí la imagen desde el editor de portada.");
          return;
        }
        const headers = new Headers({
          Authorization: `Bearer ${currentSession.access_token}`,
          "Content-Type": coverFile.type || "application/octet-stream",
          "Event-Cover-Alt": encodeCoverAltText(coverAltText),
        });
        let coverFailure: string | null = null;
        try {
          const coverEndpoint = `/api/events/${createdEventId}/cover`;
          const stateResponse = await fetch(coverEndpoint, { headers: { Authorization: `Bearer ${currentSession.access_token}` } });
          if (!stateResponse.ok) {
            const failure = await stateResponse.json().catch(() => null) as { error?: string } | null;
            throw new Error(failure?.error ?? "No pudimos preparar la portada. Volvé a elegirla en el editor de portada.");
          }
          const coverState = await stateResponse.json() as { revision: string };
          headers.set("If-Match", `"${coverState.revision}"`);
          const coverResponse = await fetch(coverEndpoint, {
            method: "PUT",
            headers,
            body: coverFile,
          });
          if (!coverResponse.ok) {
            const failure = await coverResponse.json().catch(() => null) as { error?: string } | null;
            coverFailure = failure?.error ?? "Podés volver a elegirla en el editor de portada.";
          }
        } catch {
          coverFailure = "No pudimos preparar o guardar la portada. Volvé a elegirla en el editor de portada.";
        }
        if (coverFailure) {
          await loadOrganizerData();
          setEditingEventId(createdEventId);
          setMessage(`El evento se creó, pero la portada no se guardó. ${coverFailure}`);
          return;
        }
      }
      await loadOrganizerData();
      setEditingEventId(null);
      setEventForm(emptyEvent);
      setCoverFile(null);
      setCoverAltText("");
      setTimeChoices({});
      setMessage(editingEvent ? "Evento actualizado." : "Evento creado.");
    } catch {
      setMessage("No pudimos completar la operación. Intenta nuevamente.");
    } finally {
      setSaving(false);
    }
  }

  async function removeEvent(eventId = editingEvent?.id) {
    if (
      !eventId ||
      !window.confirm("¿Eliminar este evento y sus tipos de entrada?")
    )
      return;
    setMessage("");
    setSaving(true);
    setDeletingEventId(eventId);
    try {
      const { data, error } = await supabase.from("events").delete().eq("id", eventId).select("id");
      if (error) {
        setMessage(readableEventDeletionError(error));
        return;
      }

      const deleted = data?.some(({ id }) => id === eventId) ?? false;
      const refreshedEventIds = await loadOrganizerData();
      if (deleted || (refreshedEventIds && !refreshedEventIds.includes(eventId))) {
        if (eventId === selectedEventId) setSelectedEventId(null);
        if (eventId === editingEventId) startNewEvent();
      }
      setMessage(deleted
        ? "Evento eliminado."
        : "No se pudo eliminar el evento. Puede que ya no esté disponible.");
    } catch {
      setMessage("No pudimos completar la operación. Intenta nuevamente.");
    } finally {
      setDeletingEventId(null);
      setSaving(false);
    }
  }

  async function saveTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedEvent) return;
    setTicketMessage("");
    const requestedCapacity = Number(ticketForm.maxCapacity);
    const previousCapacity =
      selectedTickets.find((ticket) => ticket.id === ticketForm.id)
        ?.maxCapacity ?? 0;
    if (
      assignedCapacity - previousCapacity + requestedCapacity >
      selectedEvent.maxCapacity
    ) {
      setTicketMessage(
        "El aforo total de los tipos de entrada no puede superar el límite del evento.",
      );
      return;
    }
    setSaving(true);
    try {
      const { error } = ticketForm.id
        ? await supabase
            .from("ticket_types")
            .update(toTicketTypeRecord({
              eventId: selectedEvent.id,
              name: ticketForm.name.trim(),
              maxCapacity: requestedCapacity,
            }))
            .eq("id", ticketForm.id)
        : await supabase.from("ticket_types").insert(toTicketTypeRecord({
            eventId: selectedEvent.id,
            name: ticketForm.name.trim(),
            maxCapacity: requestedCapacity,
          }));
      if (error) setTicketMessage(readableError(error));
      else {
        setTicketForm({ id: "", name: "", maxCapacity: "" });
        await loadOrganizerData();
      }
    } catch {
      setTicketMessage("No pudimos completar la operación. Intenta nuevamente.");
    } finally {
      setSaving(false);
    }
  }

  async function removeTicket(ticketId: string) {
    setSaving(true);
    try {
      const { error } = await supabase
        .from("ticket_types")
        .delete()
        .eq("id", ticketId);
      if (error) setMessage(readableError(error));
      else await loadOrganizerData();
    } catch {
      setMessage("No pudimos completar la operación. Intenta nuevamente.");
    } finally {
      setSaving(false);
    }
  }

  if (loading)
    return (
      <main className="grid min-h-screen place-items-center px-5 py-8 sm:px-8 sm:py-12">
        <section className="event-detail-card" aria-live="polite">
          <p className="text-zinc-400">Cargando eventos…</p>
        </section>
      </main>
    );

  if (!session) {
    return (
      <main className="registration-page grid min-h-screen place-items-center px-5 py-8 sm:px-8 sm:py-12">
        <form
          onSubmit={submitAuth}
          className="w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.055] p-6 sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-violet-300">
            Door List
          </p>
          <h1 className="mt-3 text-3xl font-bold">Panel del organizador</h1>
          <p className="mt-2 leading-6 text-zinc-400">
            Gestiona tus eventos y sus entradas con tu cuenta de Supabase.
          </p>
          <label className="mt-7 block text-sm font-medium text-zinc-200">
            Correo
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="field"
            />
          </label>
          <label className="mt-5 block text-sm font-medium text-zinc-200">
            Contraseña
            <input
              required
              minLength={6}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="field"
            />
          </label>
          {message && (
            <p aria-live="polite" className="mt-4 text-sm text-amber-300">
              {message}
            </p>
          )}
          <button disabled={saving} className="primary-button mt-7 w-full">
            {saving
              ? "Procesando…"
              : authMode === "signin"
                ? "Ingresar"
                : "Crear cuenta"}
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode(authMode === "signin" ? "signup" : "signin");
              setMessage("");
            }}
            className="mt-4 w-full text-sm text-violet-300 hover:text-violet-200">
            {authMode === "signin"
              ? "¿No tienes cuenta? Regístrate"
              : "Ya tengo cuenta"}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-violet-300">
            Door List
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Eventos</h1>
          <p className="mt-2 leading-6 text-zinc-400">Crea, publica y administra las entradas de tus eventos.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/dashboard" className="secondary-button">
            Ver panel
          </Link>
          <button
            type="button"
            onClick={startNewEvent}
            className="primary-button">
            Nuevo evento
          </button>
          <button
            type="button"
            onClick={() => void supabase.auth.signOut()}
            className="secondary-button">
            Cerrar sesión
          </button>
        </div>
      </header>
      <div role="status" aria-live="polite" aria-atomic="true">
        {message && (
          <p className="mt-8 rounded-xl border border-amber-300/25 bg-amber-300/10 px-4 py-3 text-sm text-amber-300">
            {message}
          </p>
        )}
      </div>
      <div className="mt-8 space-y-8">
        <section className="grid gap-8 xl:grid-cols-2">
          <form
            onSubmit={saveEvent}
            className="rounded-3xl border border-white/10 bg-white/[0.055] p-6 sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-bold">
                {editingEvent ? "Editar evento" : "Nuevo evento"}
              </h2>
              {editingEvent && (
                <span className="rounded-full bg-white/10 px-3 py-1 text-xs">
                  {editingEvent.status === "published"
                    ? "Publicado"
                    : "Borrador"}
                </span>
              )}
            </div>
            <label className="mt-5 block text-sm font-medium text-zinc-200">
              Título
              <input
                required
                value={eventForm.title}
                onChange={(e) =>
                  setEventForm({ ...eventForm, title: e.target.value })
                }
                className="field"
              />
            </label>
            <label className="mt-5 block text-sm font-medium text-zinc-200">
              Descripción
              <textarea
                required
                value={eventForm.description}
                onChange={(e) =>
                  setEventForm({ ...eventForm, description: e.target.value })
                }
                className="field min-h-24 resize-y"
              />
            </label>
            <fieldset className="mt-5 border-t border-white/10 pt-4">
              <legend className="pr-2 text-sm font-semibold text-zinc-100">Horarios del evento</legend>
              <label className="block text-sm font-medium text-zinc-200">
                Zona horaria
                <select className="field select-field" value={eventForm.timeZone} onChange={(e) => changeTimeZone(e.target.value)}>
                  {!timeZones.includes(eventForm.timeZone) && <option value={eventForm.timeZone}>{eventForm.timeZone}</option>}
                  {timeZones.map((timeZone) => <option key={timeZone} value={timeZone}>{timeZone}</option>)}
                </select>
              </label>
              <div className="mt-5 grid gap-5 sm:grid-cols-2">
                {calendarFields.map(({ name, label }) => {
                  const choices = calendarChoices[name];
                  const invalidTime = Boolean(eventForm[name] && choices.length === 0);
                  return (
                    <div key={name} className="min-w-0">
                      <label className="text-sm font-medium text-zinc-200">
                        {label}
                        <input
                          required={name === "startsAt" || publishing}
                          type="datetime-local"
                          value={eventForm[name]}
                          onChange={(e) => {
                            setEventForm({ ...eventForm, [name]: e.target.value });
                            setTimeChoices({ ...timeChoices, [name]: undefined });
                          }}
                          aria-invalid={invalidTime || undefined}
                          aria-describedby={invalidTime ? `${name}-error` : undefined}
                          className="field"
                        />
                      </label>
                      {invalidTime && <p id={`${name}-error`} className="mt-2 text-sm text-rose-300">Este horario no existe en la zona seleccionada.</p>}
                      {choices.length > 1 && (
                        <label className="mt-2 block text-sm font-medium text-zinc-200">
                          Esta hora ocurre dos veces. Elegí cuál usar para {label.toLowerCase()}.
                          <select required className="field select-field" value={timeChoices[name] ?? ""} onChange={(e) => setTimeChoices({ ...timeChoices, [name]: e.target.value })}>
                            <option value="">Elegir horario</option>
                            {choices.map((choice, index) => <option key={choice} value={choice}>{index === 0 ? "Primera" : "Segunda"} · {choice.slice(11, 16)} UTC</option>)}
                          </select>
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
              {editingEvent?.status === "published" && !editingEvent.checkInOpensAt && (
                <p className="mt-4 text-sm text-amber-300">Configurá la ventana de ingreso para poder validar entradas en puerta.</p>
              )}
            </fieldset>
            <div className="mt-5">
              <label className="text-sm font-medium text-zinc-200">
                Lugar
                <input
                  required
                  value={eventForm.venue}
                  onChange={(e) =>
                    setEventForm({ ...eventForm, venue: e.target.value })
                  }
                  className="field"
                />
              </label>
            </div>
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <label className="text-sm font-medium text-zinc-200">
                Aforo máximo del evento
                <input
                  required
                  min="1"
                  type="number"
                  value={eventForm.maxCapacity}
                  onChange={(e) =>
                    setEventForm({ ...eventForm, maxCapacity: e.target.value })
                  }
                  className="field"
                />
              </label>
              <label className="text-sm font-medium text-zinc-200">
                Estado
                <select
                  value={eventForm.status}
                  onChange={(e) =>
                    setEventForm({
                      ...eventForm,
                      status: e.target.value as Event["status"],
                    })
                  }
                  className="field select-field">
                  <option value="draft">Borrador</option>
                  <option value="published">Publicado</option>
                </select>
              </label>
            </div>
            {!editingEvent && (
              <fieldset className="mt-5 border-t border-white/10 pt-4">
                <legend className="pr-2 text-sm font-semibold text-zinc-100">Portada del evento</legend>
                <label className="mt-3 block text-sm font-medium text-zinc-200" htmlFor="new-event-cover">
                  Elegir una imagen (opcional)
                  <input
                    id="new-event-cover"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    aria-describedby="new-event-cover-help"
                    className="field file:mr-3 file:font-semibold file:text-violet-300"
                    onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
                  />
                  <span id="new-event-cover-help" className="mt-2 block text-sm text-zinc-400">JPEG, PNG o WebP estático de hasta 5 MB.</span>
                </label>
                {coverFile && (
                  <label className="mt-5 block text-sm font-medium text-zinc-200" htmlFor="new-event-cover-alt">
                    Texto alternativo
                    <input id="new-event-cover-alt" className="field" value={coverAltText} onChange={(e) => setCoverAltText(e.target.value)} aria-describedby="new-event-cover-alt-help" />
                    <span id="new-event-cover-alt-help" className="mt-2 block text-sm text-zinc-400">Describí la imagen. Si lo dejás en blanco, se usará el título del evento.</span>
                  </label>
                )}
              </fieldset>
            )}
            <div className="mt-6 flex flex-wrap gap-3">
              <button disabled={saving} className="primary-button">
                {saving ? "Guardando…" : "Guardar evento"}
              </button>
              {editingEvent && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => removeEvent()}
                  className="text-sm text-red-300 hover:text-red-200">
                  {deletingEventId === editingEvent.id ? "Eliminando…" : "Eliminar"}
                </button>
              )}
            </div>
            {!editingEvent && <p className="mt-3 text-sm text-zinc-400">Guardá el borrador para crear un tipo de entrada con cupo antes de publicar.</p>}
          </form>
          {editingEvent && (
            <div className="xl:col-start-1">
              <EventCoverEditor key={editingEvent.id} eventId={editingEvent.id} accessToken={session.access_token} />
            </div>
          )}
          <section className="rounded-3xl border border-white/10 bg-white/[0.055] p-6 sm:p-8 xl:col-start-2 xl:row-start-1 xl:row-span-2">
            <h2 className="text-xl font-bold">Nuevos tipos de entrada</h2>
            {!events.length ? (
              <p className="mt-4 text-zinc-400">
                Crea un evento antes de configurar sus entradas.
              </p>
            ) : (
              <>
                <label className="mt-5 block text-sm font-medium text-zinc-200">
                  Evento
                  <select
                    value={selectedEventId ?? ""}
                    onChange={(event) => {
                      const selected = events.find(
                        (item) => item.id === event.target.value,
                      );
                      if (selected) selectEventForTickets(selected);
                    }}
                    className="field select-field">
                    <option value="">Selecciona un evento</option>
                    {events.map((event) => (
                      <option key={event.id} value={event.id}>
                        {event.title}
                      </option>
                    ))}
                  </select>
                </label>
                {!selectedEvent ? (
                  <p className="mt-4 text-zinc-400">
                    Elige un evento para configurar sus entradas.
                  </p>
                ) : (
                  <>
                <div className="mt-5 rounded-xl bg-violet-500/10 px-4 py-3 text-sm text-violet-300">
                  <span className="font-semibold">
                    {assignedCapacity} / {selectedEvent.maxCapacity}
                  </span>{" "}
                  plazas asignadas ·{" "}
                  {selectedEvent.maxCapacity - assignedCapacity} disponibles
                </div>
                <form
                  onSubmit={saveTicket}
                  className="mt-5 grid gap-5 sm:grid-cols-[1fr_9rem_auto]">
                  <label className="text-sm font-medium text-zinc-200">
                    Nueva entrada
                    <input
                      required
                      placeholder="Generar VIP"
                      value={ticketForm.name}
                      onChange={(e) =>
                        setTicketForm({ ...ticketForm, name: e.target.value })
                      }
                      className="field"
                    />
                  </label>
                  <label className="text-sm font-medium text-zinc-200">
                    Capacidad
                    <input
                      required
                      min="1"
                      type="number"
                      placeholder="0"
                      value={ticketForm.maxCapacity}
                      onChange={(e) =>
                        setTicketForm({
                          ...ticketForm,
                          maxCapacity: e.target.value,
                        })
                      }
                      className="field"
                    />
                  </label>
                  <div className="flex items-end gap-2">
                    <button
                      disabled={saving}
                      className="primary-button whitespace-nowrap">
                      {ticketForm.id ? "Guardar" : "Agregar entrada"}
                    </button>
                    {ticketForm.id && (
                      <button
                        type="button"
                        onClick={() =>
                          setTicketForm({ id: "", name: "", maxCapacity: "" })
                        }
                        className="secondary-button">
                        Cancelar
                      </button>
                    )}
                  </div>
                </form>
                {ticketMessage && (
                  <p
                    aria-live="polite"
                    className="mt-3 rounded-lg border border-amber-300/25 bg-amber-300/10 px-3 py-2 text-sm text-amber-200">
                    {ticketMessage}
                  </p>
                )}
                <div className="mt-5 divide-y divide-white/10">
                  {selectedTickets.map((ticket) => (
                    <div
                      key={ticket.id}
                      className="flex items-center justify-between gap-4 py-3">
                      <div>
                        <p className="font-medium">{ticket.name}</p>
                        <p className="text-sm text-zinc-400">
                          {ticket.maxCapacity} plazas
                        </p>
                      </div>
                      <div className="flex gap-3">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            setTicketForm({
                              id: ticket.id,
                              name: ticket.name,
                              maxCapacity: String(ticket.maxCapacity),
                            })
                          }
                          className="text-sm text-violet-300 hover:text-violet-200">
                          Editar
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => removeTicket(ticket.id)}
                          className="text-sm text-red-300 hover:text-red-200">
                          Eliminar
                        </button>
                      </div>
                    </div>
                  ))}
                  {!selectedTickets.length && (
                    <p className="py-5 text-sm text-zinc-500">
                      Todavía no hay tipos de entrada.
                    </p>
                  )}
                </div>
                  </>
                )}
              </>
            )}
          </section>
        </section>
        <section className="rounded-3xl border border-white/10 bg-white/[0.055] p-6 sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">Mis eventos</h2>
              <p className="mt-1 text-sm text-zinc-400">
                Selecciona un evento para editarlo o administrar sus entradas.
              </p>
            </div>
            <span className="rounded-full bg-white/10 px-3 py-1 text-sm text-zinc-300">
              {events.length}
            </span>
          </div>
          {events.length ? (
            <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {events.map((event) => (
                <article
                  key={event.id}
                  onClick={() => selectEventForTickets(event)}
                  className={`cursor-pointer rounded-xl border p-4 transition ${selectedEventId === event.id ? "border-violet-400 bg-violet-500/10" : "border-white/10 bg-white/[0.03]"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-semibold text-white">{event.title}</h3>
                    <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs text-zinc-300">
                      {event.status === "published" ? "Publicado" : "Borrador"}
                    </span>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-zinc-300">
                    {event.description}
                  </p>
                  <dl className="mt-4 grid gap-3 rounded-lg bg-black/20 p-3 text-sm">
                    <div>
                      <dt className="text-xs text-zinc-500">Fecha y hora</dt>
                      <dd className="mt-1 font-medium text-zinc-200">
                        {formatEventDateTime(event.startsAt, event.timeZone, "medium")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500">
                        Ubicación / lugar
                      </dt>
                      <dd className="mt-1 font-medium text-zinc-200">
                        {event.venue}
                      </dd>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <dt className="text-xs text-zinc-500">Aforo máximo</dt>
                        <dd className="mt-1 font-medium text-zinc-200">
                          {event.maxCapacity}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-zinc-500">
                          Aforo asignado
                        </dt>
                        <dd className="mt-1 font-medium text-zinc-200">
                          {assignedCapacityByEvent.get(event.id) ?? 0}
                        </dd>
                      </div>
                    </div>
                  </dl>
                  {event.status === "published" && !assignedCapacityByEvent.has(event.id) && (
                    <p className="mt-3 text-sm text-amber-300">Este evento publicado no tiene tipos de entrada. Revisalo antes de volver a publicarlo.</p>
                  )}
                  <div className="mt-4 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={(clickEvent) => {
                        clickEvent.stopPropagation();
                        editEvent(event);
                      }}
                      className="text-sm font-semibold text-violet-300 hover:text-violet-200">
                      Editar
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={(clickEvent) => {
                        clickEvent.stopPropagation();
                        void removeEvent(event.id);
                      }}
                      className="text-sm font-semibold text-red-300 hover:text-red-200">
                      {deletingEventId === event.id ? "Eliminando…" : "Eliminar"}
                    </button>
                    <Link
                      href={`/eventos/${event.id}/registro`}
                      onClick={(clickEvent) => clickEvent.stopPropagation()}
                      className="text-sm font-semibold text-emerald-300 hover:text-emerald-200">
                      Abrir registro
                    </Link>
                    <button
                      type="button"
                      onClick={(clickEvent) => {
                        clickEvent.stopPropagation();
                        void copyRegistrationLink(event.id);
                      }}
                      className="text-sm font-semibold text-zinc-300 hover:text-white">
                      Copiar enlace
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="event-detail-card mt-5 text-center">
              <h3 className="text-xl font-bold text-white">Aún no hay eventos creados</h3>
              <p className="mt-2 text-zinc-400">Crea tu primer evento para comenzar a configurar sus entradas.</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

