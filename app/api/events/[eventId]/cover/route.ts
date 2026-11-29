import { EventCoverError } from "@/lib/event-covers/errors";
import { authorizeEventCover, editEventCover, readCoverRevision, uploadEventCover } from "@/lib/event-covers/service";
import { isUuid } from "@/lib/registrations/validation";

export const runtime = "nodejs";

type CoverRouteContext = { params: Promise<{ eventId: string }> };
const cacheControl = "private, no-store";

async function handleCover(request: Request, { params }: CoverRouteContext) {
  try {
    const { eventId } = await params;
    if (!isUuid(eventId)) throw new EventCoverError(400);
    const access = await authorizeEventCover(request, eventId);
    let state = access.state;
    if (request.method === "PUT" || request.method === "PATCH" || request.method === "DELETE") {
      const revision = readCoverRevision(request);
      if (revision !== state.revision) throw new EventCoverError(412);
      state = request.method === "PUT"
        ? await uploadEventCover(request, access.client, access.owner, revision)
        : await editEventCover(request, access.client, access.owner, revision);
    }
    return Response.json(state, {
      headers: { "Cache-Control": cacheControl, ETag: `"${state.revision}"` },
    });
  } catch (error) {
    const failure = error instanceof EventCoverError ? error : new EventCoverError(503);
    return Response.json({ error: failure.message }, {
      status: failure.status,
      headers: { "Cache-Control": cacheControl },
    });
  }
}

export { handleCover as GET, handleCover as PUT, handleCover as PATCH, handleCover as DELETE };
