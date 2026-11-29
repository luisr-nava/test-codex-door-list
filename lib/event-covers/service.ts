import "server-only";

import { randomBytes } from "node:crypto";
import { createSupabaseServerClient, createSupabaseStorageClient } from "@/lib/supabase/server";
import type { EventCoverState } from "@/lib/types";
import { EventCoverError } from "./errors";
import { eventCoverBucket } from "./limits";
import { reconcileEventCovers } from "./reconcile";
import { readCoverBody, validateCoverImage } from "./validate-image";

type CoverClient = ReturnType<typeof createSupabaseStorageClient>;
type CoverOwner = { p_event_id: string; p_user_id: string };
type CoverMutation = CoverOwner & {
  p_revision: string;
  p_operation: "activate" | "edit" | "remove";
  p_alt_text?: string | null;
  p_token?: string;
  p_content_type?: string;
  p_byte_size?: number;
};

export async function authorizeEventCover(request: Request, eventId: string) {
  const accessToken = request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!accessToken) throw new EventCoverError(401);

  const supabase = createSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser(accessToken);
  if (error && (error.status === 0 || (error.status ?? 0) >= 500)) throw new EventCoverError(503);
  if (error || !user) throw new EventCoverError(401);

  const client = createSupabaseStorageClient();
  const owner = { p_event_id: eventId, p_user_id: user.id };
  const { data, error: stateError } = await client.rpc("get_event_cover_state", owner);
  if (stateError) throw new EventCoverError(503);
  if (data === null) throw new EventCoverError(404);
  return { client, owner, state: data as EventCoverState };
}

export function readCoverRevision(request: Request) {
  const header = request.headers.get("if-match");
  if (header === null) throw new EventCoverError(428);
  const revision = /^"(0|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})"$/.exec(header)?.[1];
  if (!revision) throw new EventCoverError(400);
  return revision;
}

function normalizeAltText(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "string" || value.includes("\0") || Buffer.from(value).toString() !== value) {
    throw new EventCoverError(400);
  }
  return value.trim() || null;
}

function readAltHeader(request: Request) {
  const header = request.headers.get("event-cover-alt");
  if (!header) return null;
  const bytes = Buffer.from(header, "base64url");
  const encoded = bytes.toString("base64url");
  const padded = encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=");
  if (header !== encoded && header !== padded) throw new EventCoverError(400);
  try {
    return normalizeAltText(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new EventCoverError(400);
  }
}

async function readAltBody(request: Request) {
  const bytes = await readCoverBody(request, 16_384, 400);
  try {
    const body: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!body || typeof body !== "object" || !("altText" in body) || Object.keys(body).length !== 1) {
      throw new EventCoverError(400);
    }
    return normalizeAltText(body.altText);
  } catch {
    throw new EventCoverError(400);
  }
}

async function cleanupRetiredCovers() {
  try {
    await reconcileEventCovers(createSupabaseStorageClient(AbortSignal.timeout(5_000)), eventCoverBucket);
  } catch {
    // The database retains the claim for another attempt after the lease.
    console.warn("Event cover cleanup deferred.");
  }
}

async function discardCandidate(client: CoverClient, eventId: string, token: string) {
  try {
    const { error } = await client.rpc("discard_event_cover_candidate", { p_event_id: eventId, p_token: token });
    if (error) return;
    await cleanupRetiredCovers();
  } catch {
    // Expiry makes the candidate eligible for cleanup if the RPC was unavailable.
  }
}

async function mutateCover(client: CoverClient, args: CoverMutation) {
  const result = await client.rpc("mutate_event_cover", args);
  if (result.error || !result.data) throw new EventCoverError(503);
  return result.data as { status: number; state?: EventCoverState };
}

export async function uploadEventCover(
  request: Request, client: CoverClient, owner: CoverOwner, revision: string,
) {
  const altText = readAltHeader(request);
  const { bytes, contentType } = await validateCoverImage(request);
  const token = randomBytes(32).toString("hex");
  const { data: status, error } = await client.rpc("register_event_cover_candidate", {
    ...owner, p_revision: revision, p_token: token,
  });
  if (error || typeof status !== "number") throw new EventCoverError(503);
  if (status !== 200) throw new EventCoverError(status);

  try {
    const uploadSignal = AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]);
    const storage = createSupabaseStorageClient(uploadSignal).storage.from(eventCoverBucket);
    const { error: uploadError } = await storage.upload(token, bytes, {
      contentType, upsert: false, cacheControl: "0",
    });
    if (uploadError) throw uploadError;
  } catch {
    await discardCandidate(client, owner.p_event_id, token);
    throw new EventCoverError(503);
  }

  const mutation: CoverMutation = {
    ...owner, p_revision: revision, p_operation: "activate", p_alt_text: altText,
    p_token: token, p_content_type: contentType, p_byte_size: bytes.length,
  };
  let result;
  let uncertain = false;
  try {
    result = await mutateCover(client, mutation);
  } catch {
    // A replay returns the committed state if this token already became current.
    uncertain = true;
    result = await mutateCover(client, mutation);
  }
  if (result.status !== 200 || !result.state) {
    if (!uncertain) await discardCandidate(client, owner.p_event_id, token);
    // On an uncertain activation the registry resolves expiry and safely skips active tokens.
    throw new EventCoverError(uncertain || result.status === 200 ? 503 : result.status);
  }
  await cleanupRetiredCovers();
  return result.state;
}

export async function editEventCover(
  request: Request, client: CoverClient, owner: CoverOwner, revision: string,
) {
  const removing = request.method === "DELETE";
  const result = await mutateCover(client, {
    ...owner, p_revision: revision, p_operation: removing ? "remove" : "edit",
    p_alt_text: removing ? null : await readAltBody(request),
  });
  if (result.status !== 200 || !result.state) throw new EventCoverError(result.status === 200 ? 503 : result.status);
  if (removing) await cleanupRetiredCovers();
  return result.state;
}
