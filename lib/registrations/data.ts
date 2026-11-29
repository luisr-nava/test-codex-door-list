import "server-only";

import { eventCoverTokenPattern } from "@/lib/event-covers/limits";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  PublicEvent,
  PublicEventCoverProjection,
  PublicEventRegistration,
  PublicEventSummary,
  PublicTicket,
  RegistrationResultCode,
} from "@/lib/types";

type PublicEventRow = Omit<PublicEvent, "cover"> & { cover?: PublicEventCoverProjection | null };
type PublicEventSummaryRow = PublicEventRow & Omit<PublicEventSummary, keyof PublicEvent>;

function mapEventCover(cover: PublicEventRow["cover"]): PublicEvent["cover"] {
  return cover ? { url: `/portadas/${cover.token}`, altText: cover.altText } : null;
}

type RegistrationRpcResult = {
  ok: boolean;
  code: RegistrationResultCode;
  ticketCode?: string;
};

function isPublicTicket(value: unknown): value is PublicTicket {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PublicTicket>;
  return Boolean(
    typeof candidate.code === "string"
      && (candidate.status === "valid" || candidate.status === "used" || candidate.status === "revoke")
      && typeof candidate.createdAt === "string"
      && candidate.attendee
      && typeof candidate.attendee.name === "string"
      && typeof candidate.attendee.email === "string"
      && candidate.event
      && typeof candidate.event.title === "string"
      && typeof candidate.event.startsAt === "string"
      && typeof candidate.event.timeZone === "string"
      && typeof candidate.event.venue === "string"
      && candidate.ticketType
      && typeof candidate.ticketType.name === "string",
  );
}

function isPublicEventRegistration(
  value: unknown,
): value is Omit<PublicEventRegistration, "event"> & { event: PublicEventRow } {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PublicEventRegistration>;
  return Boolean(
    isPublicEvent(candidate.event)
      && Array.isArray(candidate.ticketTypes)
      && candidate.ticketTypes.every((ticket) => (
        typeof ticket.id === "string"
        && typeof ticket.name === "string"
        && typeof ticket.remainingCapacity === "number"
      )),
  );
}

function isPublicEvent(value: unknown): value is PublicEventRow {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PublicEventRow>;
  const { cover } = candidate;
  return Boolean(
    typeof candidate.id === "string"
      && typeof candidate.title === "string"
      && typeof candidate.description === "string"
      && typeof candidate.startsAt === "string"
      && typeof candidate.timeZone === "string"
      && typeof candidate.venue === "string"
      && (cover == null || (
        typeof cover.token === "string" && eventCoverTokenPattern.test(cover.token)
        && typeof cover.altText === "string"
      )),
  );
}

function isPublicEventSummary(value: unknown): value is PublicEventSummaryRow {
  if (!isPublicEvent(value)) return false;
  const candidate = value as PublicEventSummaryRow;
  return (
    (candidate.availableTicketTypes === undefined || typeof candidate.availableTicketTypes === "number")
    && (candidate.remainingCapacity === undefined || typeof candidate.remainingCapacity === "number")
  );
}

export async function getPublicEvents(): Promise<PublicEventSummary[]> {
  const supabase = createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_public_events");

  if (error) throw error;
  if (!Array.isArray(data) || !data.every(isPublicEventSummary)) {
    throw new Error("The public events response has an invalid shape.");
  }

  return data.map((event) => ({ ...event, cover: mapEventCover(event.cover) }));
}

export async function getPublicEventRegistration(eventId: string): Promise<PublicEventRegistration | null> {
  const supabase = createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_public_event_registration", {
    p_event_id: eventId,
  });

  if (error) throw error;
  if (data === null) return null;
  if (!isPublicEventRegistration(data)) {
    throw new Error("The public event registration response has an invalid shape.");
  }

  return { ...data, event: { ...data.event, cover: mapEventCover(data.event.cover) } };
}

export async function createPublicRegistration(input: {
  eventId: string;
  ticketTypeId: string;
  name: string;
  email: string;
}) {
  const supabase = createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_public_registration", {
    p_event_id: input.eventId,
    p_ticket_type_id: input.ticketTypeId,
    p_name: input.name,
    p_email: input.email,
  });

  if (error) throw error;
  if (!data || typeof data !== "object") {
    throw new Error("The registration response has an invalid shape.");
  }

  return data as RegistrationRpcResult;
}

export async function getPublicTicket(code: string) {
  const supabase = createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_public_ticket", {
    p_code: code,
  });

  if (error) throw error;
  if (data === null) return null;
  if (!isPublicTicket(data)) {
    throw new Error("The public ticket response has an invalid shape.");
  }

  return data;
}
