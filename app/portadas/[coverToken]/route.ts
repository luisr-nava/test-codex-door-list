import { eventCoverBucket, eventCoverTokenPattern } from "@/lib/event-covers/limits";
import { createSupabaseStorageClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function imageError(status: 404 | 503) {
  const message = status === 404 ? "Portada no disponible." : "No pudimos cargar la portada. Volvé a intentarlo.";
  return Response.json({ error: message }, { status, headers });
}

export async function GET(_request: Request, { params }: { params: Promise<{ coverToken: string }> }) {
  const { coverToken } = await params;
  if (!eventCoverTokenPattern.test(coverToken)) return imageError(404);

  try {
    const client = createSupabaseStorageClient(AbortSignal.timeout(15_000));
    const { data: contentType, error: lookupError } = await client.rpc("get_public_event_cover", { p_token: coverToken });
    if (lookupError) return imageError(503);
    if (!contentType) return imageError(404);

    const { data, error } = await client.storage.from(eventCoverBucket).download(coverToken).asStream();
    if (error) {
      const missing = ("statusCode" in error && String(error.statusCode) === "404")
        || ("status" in error && String(error.status) === "404");
      return imageError(missing ? 404 : 503);
    }
    if (!data) return imageError(503);
    return new Response(data, { headers: { ...headers, "Content-Type": contentType } });
  } catch {
    return imageError(503);
  }
}
