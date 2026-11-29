"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { validateRegistrationRequest } from "@/lib/registrations/validation";
import type {
  ApiErrorResponse,
  PublicEventRegistration,
  PublicTicketType,
  RegistrationFormState,
  RegistrationSuccessResponse,
} from "@/lib/types";

type RegistrationFormProps = {
  eventId: string;
  eventTitle: string;
  initialTicketTypes: PublicTicketType[];
  eventDetails: ReactNode;
  eventMedia: ReactNode;
};

const formHeading = "scroll-mt-6 rounded-sm text-2xl font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-300";

export function RegistrationForm({
  eventId,
  eventTitle,
  initialTicketTypes,
  eventDetails,
  eventMedia,
}: RegistrationFormProps) {
  const draftKey = `door-list:registration-draft:${eventId}`;
  const [state, setState] = useState<RegistrationFormState>({
    status: "idle",
    ticketTypes: initialTicketTypes,
  });
  const [pending, setPending] = useState(false);
  const [ticketTypeId, setTicketTypeId] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [draftReady, setDraftReady] = useState(false);
  const [draftStorageAvailable, setDraftStorageAvailable] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const submitting = useRef(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const ticketTypes = state.ticketTypes ?? initialTicketTypes;
  const availableTicketTypes = ticketTypes.filter((ticket) => ticket.remainingCapacity > 0);
  const eventClosed = state.code === "EVENT_UNAVAILABLE";
  const soldOut = availableTicketTypes.length === 0;
  const confirmed = state.status === "success";
  const terminal = eventClosed || soldOut;
  const availabilityLabel = confirmed ? "Registro confirmado"
    : eventClosed ? "Registro cerrado"
    : soldOut ? "Entradas agotadas"
    : `${availableTicketTypes.length} ${availableTicketTypes.length === 1 ? "tipo de entrada disponible" : "tipos de entrada disponibles"}`;

  useEffect(() => {
    let storageAvailable = false;
    try {
      const storedDraft = window.sessionStorage.getItem(draftKey);
      if (storedDraft) {
        const parsed: unknown = JSON.parse(storedDraft);
        if (parsed && typeof parsed === "object") {
          const draft = parsed as { name?: unknown; email?: unknown };
          const restoredName = typeof draft.name === "string" ? draft.name.slice(0, 160) : "";
          const restoredEmail = typeof draft.email === "string" ? draft.email.slice(0, 320) : "";
          setName(restoredName);
          setEmail(restoredEmail);
          setDraftRestored(Boolean(restoredName || restoredEmail));
        } else {
          window.sessionStorage.removeItem(draftKey);
        }
      }
      storageAvailable = true;
    } catch {
      // Keep the form usable when this browser blocks session storage.
    }
    setDraftStorageAvailable(storageAvailable);
    setDraftReady(true);
  }, [draftKey]);

  useEffect(() => {
    if (!draftReady || !draftStorageAvailable) return;
    try {
      if (confirmed) {
        window.sessionStorage.removeItem(draftKey);
      } else if (name || email) {
        window.sessionStorage.setItem(draftKey, JSON.stringify({ name, email }));
      } else {
        window.sessionStorage.removeItem(draftKey);
      }
    } catch {
      // Storage can become unavailable after the draft is restored.
    }
  }, [confirmed, draftKey, draftReady, draftStorageAvailable, email, name]);

  useEffect(() => {
    if (confirmed || (state.status === "error" && terminal)) resultHeading.current?.focus();
  }, [confirmed, state.status, terminal]);

  async function submitRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || terminal || confirmed) return;
    const input = {
      ticketTypeId: availableTicketTypes.length === 1 ? availableTicketTypes[0].id : ticketTypeId,
      name: name.trim(),
      email: email.trim(),
    };
    const fieldErrors = validateRegistrationRequest(input);
    if (Object.keys(fieldErrors).length) {
      setState({
        status: "error",
        code: "INVALID_INPUT",
        message: "Revisá los campos marcados antes de continuar.",
        fieldErrors,
        ticketTypes,
      });
      return;
    }

    submitting.current = true;
    setPending(true);
    setState({ status: "idle", ticketTypes });
    try {
      const response = await fetch(`/api/events/${eventId}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null) as ApiErrorResponse | null;
        let code = payload?.error;
        if (code === "TICKET_UNAVAILABLE") {
          setTicketTypeId("");
          const refreshed = await fetch(`/api/events/${eventId}/register`, { cache: "no-store" }).catch(() => null);
          if (refreshed?.status === 404) {
            code = "EVENT_UNAVAILABLE";
          } else {
            const registration = refreshed?.ok
              ? await refreshed.json().catch(() => null) as PublicEventRegistration | null
              : null;
            const refreshedTypes = Array.isArray(registration?.ticketTypes) ? registration.ticketTypes : null;
            setState({
              status: "error",
              code: "TICKET_UNAVAILABLE",
              message: refreshedTypes
                ? "La entrada seleccionada se agotó. Elegí otra opción disponible."
                : "La entrada seleccionada se agotó y no pudimos actualizar los cupos. Volvé a elegir una entrada e intentá de nuevo.",
              ticketTypes: refreshedTypes ?? ticketTypes,
            });
            return;
          }
        }
        if (code === "EVENT_UNAVAILABLE") {
          setState({ status: "error", code, ticketTypes });
        } else if (code === "DUPLICATE_EMAIL") {
          setState({
            status: "error", code, ticketTypes,
            fieldErrors: { email: "Ya hay una reserva con este correo. Buscá el email de confirmación del evento, incluso en spam. Si no lo encontrás, contactá a la organización." },
          });
        } else {
          setState({
            status: "error",
            code: code === "INVALID_INPUT" ? code : "UNEXPECTED_ERROR",
            message: code === "INVALID_INPUT"
              ? "Revisá los datos e intentá nuevamente."
              : "No pudimos completar el registro. Volvé a intentarlo.",
            ticketTypes,
          });
        }
        return;
      }

      const payload = await response.json() as RegistrationSuccessResponse;
      setState({
        status: "success",
        code: "SUCCESS",
        message: payload.emailStatus === "sent"
          ? "Tu lugar quedó confirmado. Te enviamos la entrada por email."
          : "Tu lugar quedó confirmado, pero no pudimos enviarte el email.",
        ticketCode: payload.ticketCode,
        emailStatus: payload.emailStatus,
      });
      try {
        window.sessionStorage.removeItem(draftKey);
      } catch {
        // The registration remains confirmed even if the draft cannot be cleared.
      }
    } catch {
      setState((current) => ({
        status: "error",
        code: "UNEXPECTED_ERROR",
        message: "No pudimos completar el registro. Revisá tu conexión y volvé a intentarlo.",
        ticketTypes: current.ticketTypes,
      }));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  function renderPanel() {
    if (confirmed) {
      return (
        <section className="registration-success" aria-live="polite">
          <div className="registration-success-icon" aria-hidden="true">✓</div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-emerald-300">Registro confirmado</p>
          <h2 id="formulario" ref={resultHeading} tabIndex={-1} className={`mt-3 ${formHeading}`}>Tu lugar está reservado</h2>
          <p className="mt-3 break-words leading-7 text-zinc-300">
            Registramos tus datos para <strong className="text-white">{eventTitle}</strong>.
            Conservá tu entrada para presentarla al ingresar.
          </p>
          {state.message && (
            <p className={`mt-4 rounded-xl border px-4 py-3 text-sm leading-6 ${
              state.emailStatus === "failed"
                ? "border-amber-300/20 bg-amber-300/[0.07] text-amber-200"
                : "border-emerald-300/20 bg-emerald-300/[0.07] text-emerald-200"
            }`}>
              {state.message}
            </p>
          )}
          {state.ticketCode && <Link href={`/entradas/${state.ticketCode}`} className="primary-button mt-6 inline-flex min-h-11 items-center">Ver mi entrada</Link>}
        </section>
      );
    }

    if (terminal) {
      return (
        <section className="rounded-3xl border border-amber-300/20 bg-amber-300/[0.06] p-7 sm:p-8" aria-live="polite">
          <h2 id="formulario" ref={resultHeading} tabIndex={-1} className={formHeading}>
            {eventClosed ? "El registro está cerrado" : "No quedan lugares disponibles"}
          </h2>
          <p className="mt-3 leading-7 text-amber-100">
            {eventClosed
              ? "Ya no se pueden hacer reservas para este evento."
              : "Todas las entradas están agotadas. Si se libera un lugar, podés volver a consultar esta página."}
          </p>
          <Link href="/" className="secondary-button mt-5 inline-flex min-h-11 items-center">Volver a eventos</Link>
        </section>
      );
    }

    return (
      <form onSubmit={submitRegistration} className="rounded-3xl border border-white/10 bg-white/[0.055] p-6 shadow-2xl shadow-black/30 sm:p-8">
        <div>
          <h2 id="formulario" tabIndex={-1} className={formHeading}>Datos del asistente</h2>
          <p className="mt-2 leading-6 text-zinc-400">Completá tus datos para continuar.</p>
          <p className="mt-2 text-sm leading-6 text-zinc-400" role={draftRestored ? "status" : undefined} aria-live={draftRestored ? "polite" : undefined}>
            {!draftReady
              ? "Recuperando tus datos…"
              : draftStorageAvailable
                ? draftRestored
                  ? "Recuperamos el borrador de esta pestaña. Se elimina al confirmar o cerrar la pestaña."
                  : "El borrador queda en esta pestaña y se elimina al confirmar o cerrarla."
                : "No se pudo guardar el borrador. Tus datos se mantienen mientras esta página esté abierta."}
          </p>
        </div>

        <div className="mt-7 space-y-5">
          {availableTicketTypes.length === 1 ? (
            <div>
              <p className="block text-sm font-medium text-zinc-200">Tipo de entrada</p>
              <p className="field mt-2 flex min-h-11 items-center text-zinc-100">
                {availableTicketTypes[0].name} · {availableTicketTypes[0].remainingCapacity} disponibles
              </p>
            </div>
          ) : (
            <label className="block text-sm font-medium text-zinc-200" htmlFor="ticketTypeId">
              Tipo de entrada
              <select
                id="ticketTypeId"
                name="ticketTypeId"
                required
                disabled={pending || !draftReady}
                value={ticketTypeId}
                onChange={(event) => setTicketTypeId(event.target.value)}
                aria-invalid={Boolean(state.fieldErrors?.ticketTypeId)}
                aria-describedby={state.fieldErrors?.ticketTypeId ? "ticket-error" : undefined}
                className="field select-field min-h-11"
              >
                <option value="">Seleccioná una entrada</option>
                {availableTicketTypes.map((ticket) => (
                  <option key={ticket.id} value={ticket.id}>
                    {ticket.name} · {ticket.remainingCapacity} disponibles
                  </option>
                ))}
              </select>
              {state.fieldErrors?.ticketTypeId && <span id="ticket-error" className="mt-2 block text-sm text-rose-300">{state.fieldErrors.ticketTypeId}</span>}
            </label>
          )}

          <label className="block text-sm font-medium text-zinc-200" htmlFor="attendeeName">
            Nombre
            <input
              id="attendeeName"
              name="name"
              required
              maxLength={160}
              autoComplete="name"
              disabled={pending || !draftReady}
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={Boolean(state.fieldErrors?.name)}
              aria-describedby={state.fieldErrors?.name ? "name-error" : undefined}
              className="field min-h-11"
              placeholder="Tu nombre y apellido"
            />
            {state.fieldErrors?.name && <span id="name-error" className="mt-2 block text-sm text-rose-300">{state.fieldErrors.name}</span>}
          </label>

          <label className="block text-sm font-medium text-zinc-200" htmlFor="attendeeEmail">
            <span id="email-label">Email</span>
            <span id="email-hint" className="mt-1 block text-sm font-normal text-zinc-400">
              Enviaremos la entrada a este correo si el registro se confirma.
            </span>
            <input
              id="attendeeEmail"
              name="email"
              required
              type="email"
              maxLength={320}
              inputMode="email"
              autoComplete="email"
              disabled={pending || !draftReady}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (state.code === "DUPLICATE_EMAIL") setState({ status: "idle", ticketTypes });
              }}
              aria-invalid={Boolean(state.fieldErrors?.email)}
              aria-labelledby="email-label"
              aria-describedby={state.fieldErrors?.email ? "email-hint email-error" : "email-hint"}
              className="field min-h-11"
              placeholder="nombre@ejemplo.com"
            />
            {state.fieldErrors?.email && <span id="email-error" role="alert" className="mt-2 block text-sm text-rose-300">{state.fieldErrors.email}</span>}
          </label>
        </div>

        {state.message && (
          <p
            role="status"
            aria-live="polite"
            className="mt-5 rounded-xl border border-amber-300/20 bg-amber-300/[0.07] px-4 py-3 text-sm leading-6 text-amber-200"
          >
            {state.message}
          </p>
        )}

        <button type="submit" disabled={pending || !draftReady} className="primary-button mt-7 min-h-11 w-full">
          <span className="button-label">
            {pending ? "Confirmando…" : !draftReady ? "Recuperando datos…" : "Confirmar registro"}
          </span>
        </button>
        <p className="mt-4 text-center text-sm leading-6 text-zinc-400">
          Validaremos la disponibilidad nuevamente antes de confirmar.
        </p>
      </form>
    );
  }

  return (
    <div className="mt-6 grid items-start gap-6 sm:mt-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(22rem,0.72fr)] lg:gap-12">
      <section className="flex min-w-0 flex-col gap-5">
        {eventDetails}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className={`text-sm ${confirmed ? "text-emerald-300" : terminal ? "text-amber-300" : "text-zinc-300"}`}>
            {availabilityLabel}
          </p>
          <a href="#formulario" className="secondary-button inline-flex min-h-11 items-center lg:hidden">
            {confirmed ? "Ver mi registro" : terminal ? "Ver estado del registro" : "Ir al formulario"}
          </a>
        </div>
        {eventMedia}
      </section>
      {renderPanel()}
    </div>
  );
}
