"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function EventsLoadError() {
  const router = useRouter();
  const [isRefreshing, startTransition] = useTransition();

  return (
    <section className="event-detail-card mt-5 text-center" role="alert">
      <h2 className="text-2xl font-bold text-white">No pudimos cargar los eventos</h2>
      <p className="mx-auto mt-3 max-w-lg leading-7 text-zinc-300">
        Revisá tu conexión y volvé a intentarlo.
      </p>
      <button
        type="button"
        disabled={isRefreshing}
        onClick={() => startTransition(() => router.refresh())}
        className="secondary-button mt-6 inline-flex min-h-11 items-center justify-center"
      >
        {isRefreshing ? "Cargando eventos…" : "Reintentar"}
      </button>
      {isRefreshing && <span className="sr-only" role="status">Volviendo a consultar los eventos.</span>}
    </section>
  );
}
