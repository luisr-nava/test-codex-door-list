"use client";

import { useState } from "react";
import type { PublicEventCover } from "@/lib/types";

function CoverImage({ cover }: { cover: PublicEventCover }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <img
      ref={(image) => {
        if (image?.complete && image.naturalWidth > 0) setLoaded(true);
      }}
      src={cover.url}
      alt={cover.altText}
      aria-hidden={!loaded}
      loading="lazy"
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setLoaded(false)}
      className={`absolute inset-0 size-full bg-zinc-900 object-contain ${loaded ? "visible" : "invisible"}`}
    />
  );
}

export function EventCover({ cover }: { cover: PublicEventCover | null }) {
  return (
    <div className="relative grid aspect-video w-full max-w-[30rem] place-items-center overflow-hidden rounded-xl bg-zinc-900 ring-1 ring-inset ring-white/10" data-event-cover="">
      <div aria-hidden="true" className="grid h-10 w-14 place-items-center rounded-lg border border-zinc-600">
        <span className="h-3 w-7 rounded border border-zinc-600" />
      </div>
      {cover && <CoverImage key={cover.url} cover={cover} />}
    </div>
  );
}
