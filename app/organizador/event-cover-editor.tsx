"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { maxEventCoverBytes } from "@/lib/event-covers/limits";
import type { ApiErrorResponse, EventCoverState } from "@/lib/types";

function encodeAltText(text: string) {
  const bytes = new TextEncoder().encode(text);
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function EventCoverEditor({ eventId, accessToken }: { eventId: string; accessToken: string }) {
  const [coverState, setCoverState] = useState<EventCoverState | null>(null);
  const [altText, setAltText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState<"GET" | "PUT" | "PATCH" | "DELETE" | null>("GET");
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const [stale, setStale] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const currentToken = useRef(accessToken);
  const endpoint = `/api/events/${eventId}/cover`;

  useEffect(() => {
    currentToken.current = accessToken;
  }, [accessToken]);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (busy.current && !signal) return;
    busy.current = true;
    setPending("GET");
    setFeedback(null);
    try {
      const response = await fetch(endpoint, { headers: { Authorization: `Bearer ${currentToken.current}` }, signal });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as ApiErrorResponse | null;
        throw new Error(payload?.error ?? "No pudimos cargar la portada.");
      }
      const state = await response.json() as EventCoverState;
      if (signal?.aborted) return;
      setCoverState(state);
      setAltText(state.cover?.altText ?? "");
      setStale(false);
    } catch (error) {
      if (signal?.aborted) return;
      const text = error instanceof Error && error.name === "Error"
        ? error.message : "No pudimos cargar la portada. Volvé a intentarlo.";
      setFeedback({ text, error: true });
    } finally {
      if (!signal?.aborted) {
        busy.current = false;
        setPending(null);
      }
    }
  }, [endpoint]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function save(method: "PUT" | "PATCH" | "DELETE") {
    if (busy.current || stale || !coverState) return;
    if (method === "PUT" && (!file || file.size > maxEventCoverBytes)) {
      setFeedback({ text: "Elegí una imagen de hasta 5 MB.", error: true });
      return;
    }

    busy.current = true;
    setPending(method);
    setFeedback(null);
    try {
      const headers = new Headers({
        Authorization: `Bearer ${accessToken}`,
        "If-Match": `"${coverState.revision}"`,
      });
      let body: BodyInit | undefined;
      if (method === "PUT" && file) {
        body = file;
        headers.set("Content-Type", file.type || "application/octet-stream");
        headers.set("Event-Cover-Alt", encodeAltText(altText));
      } else if (method === "PATCH") {
        headers.set("Content-Type", "application/json");
        body = JSON.stringify({ altText });
      }

      const response = await fetch(endpoint, { method, headers, body });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as ApiErrorResponse | null;
        setStale(response.status === 412 || response.status === 409);
        setFeedback({ text: payload?.error ?? "No pudimos guardar la portada. Volvé a intentarlo.", error: true });
        return;
      }
      const state = await response.json() as EventCoverState;
      setCoverState(state);
      setAltText(state.cover?.altText ?? "");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      setFeedback({ text: method === "DELETE" ? "Portada eliminada." : "Cambios de portada guardados." });
    } catch {
      setFeedback({ text: "No pudimos guardar la portada. Volvé a intentarlo.", error: true });
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(file ? "PUT" : "PATCH");
  }

  return (
    <form onSubmit={submit} className="rounded-3xl border border-white/10 bg-white/[0.055] p-6 sm:p-8">
      <h2 className="text-xl font-bold text-white">Portada del evento</h2>
      <p className="mt-2 text-sm text-zinc-300">
        {coverState ? (coverState.cover ? "El evento tiene una portada guardada." : "El evento está sin portada.") :
          pending === "GET" ? "Cargando portada…" : "Estado de la portada no disponible."}
      </p>
      {coverState && (
        <fieldset disabled={Boolean(pending) || stale} className="mt-5 min-w-0 space-y-5">
          <label className="block text-sm font-medium text-zinc-200" htmlFor="cover-file">
            {coverState.cover ? "Elegir una imagen de reemplazo" : "Elegir una imagen"}
            <input
              ref={fileInput}
              id="cover-file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-describedby="cover-file-help"
              className="field file:mr-3 file:font-semibold file:text-violet-300"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <span id="cover-file-help" className="mt-2 block text-sm text-zinc-400">JPEG, PNG o WebP estático de hasta 5 MB.</span>
          </label>
          <label className="block text-sm font-medium text-zinc-200" htmlFor="cover-alt">
            Texto alternativo
            <input id="cover-alt" className="field" value={altText} onChange={(event) => setAltText(event.target.value)} aria-describedby="cover-alt-help" />
            <span id="cover-alt-help" className="mt-2 block text-sm text-zinc-400">Describí la imagen. Si dejás el campo en blanco, se usará el título del evento.</span>
          </label>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={!file && (!coverState.cover || altText.trim() === (coverState.cover.altText ?? ""))} className="primary-button min-h-11">
              {pending === "PUT" || pending === "PATCH" ? "Guardando portada…" : "Guardar portada"}
            </button>
            {coverState.cover && (
              <button type="button" className="secondary-button min-h-11" onClick={() => void save("DELETE")}>
                <span className="text-red-200">{pending === "DELETE" ? "Quitando portada…" : "Quitar portada"}</span>
              </button>
            )}
          </div>
        </fieldset>
      )}
      <p aria-live="polite" aria-atomic="true" className={feedback ? `mt-4 text-sm ${feedback.error ? "text-red-200" : "text-emerald-300"}` : undefined}>
        {feedback?.text}
      </p>
      {!pending && (stale || !coverState) && (
        <button type="button" className="secondary-button mt-4 min-h-11" onClick={() => void load()}>
          Recargar portada
        </button>
      )}
    </form>
  );
}
