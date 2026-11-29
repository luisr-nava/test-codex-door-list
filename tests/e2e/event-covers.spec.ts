import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { crc32, deflateSync } from "node:zlib";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { cleanEventFixture, eventFixture } from "../db/event-fixture.mjs";
import { runSql, sqlLiteral } from "../db/psql.mjs";
import { reconcileEventCovers } from "../../lib/event-covers/reconcile";
import {
  eventCard,
  openOrganizer,
  organizerSession,
  requireLocalE2E,
} from "./event-deletion-support";

requireLocalE2E();

const bucket = "event-covers";
const coverRoute = (id: string) => `/api/events/${id}/cover`;
const publicRoute = (id: string) => `/eventos/${id}/registro`;
const registerRoute = (id: string) => `/api/events/${id}/register`;

async function image(
  width = 48,
  height = 32,
  format: "png" | "jpeg" | "webp" = "png",
  background = "#d9cef0",
) {
  return sharp({ create: { width, height, channels: 3, background } })
    .toFormat(format)
    .toBuffer();
}

function pngChunk(type: string, data: Buffer) {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length);
  chunk.write(type, 4, "ascii");
  data.copy(chunk, 8);
  chunk.writeUInt32BE(
    crc32(chunk.subarray(4, 8 + data.length)),
    8 + data.length,
  );
  return chunk;
}

function sizedPng(png: Buffer, size: number) {
  const text = Buffer.alloc(size - png.length - 12, 65);
  text[1] = 0; // Keyword followed by the text payload.
  return Buffer.concat([
    png.subarray(0, -12),
    pngChunk("tEXt", text),
    png.subarray(-12),
  ]);
}

async function state(request: APIRequestContext, id: string, token: string) {
  const response = await request.get(coverRoute(id), {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  return { etag: response.headers().etag, body: await response.json() };
}

async function upload(
  request: APIRequestContext,
  id: string,
  token: string,
  etag: string,
  bytes: Buffer,
  alt = "",
) {
  return request.put(coverRoute(id), {
    headers: {
      "Authorization": `Bearer ${token}`,
      "If-Match": etag,
      "Content-Type": "image/png",
      "Event-Cover-Alt": Buffer.from(alt).toString("base64url"),
    },
    data: bytes,
  });
}

async function publicCover(request: APIRequestContext, id: string) {
  const response = await request.get(registerRoute(id));
  expect(response.status()).toBe(200);
  return (await response.json()).event.cover as {
    url: string;
    altText: string;
  } | null;
}

function localStorageKey(expectedUrl: string) {
  const npx = process.platform === "win32" ? "npx.cmd" : "npx";
  const status = spawnSync(`${npx} --yes supabase@latest status -o json`, {
    encoding: "utf8",
    shell: true,
    windowsHide: true,
  });
  if (status.status !== 0)
    throw new Error("Could not read local Supabase status.");
  const parsed = JSON.parse(status.stdout);
  if (
    new URL(parsed.API_URL).origin !== new URL(expectedUrl).origin ||
    !parsed.SERVICE_ROLE_KEY
  ) {
    throw new Error("Could not establish local Storage credentials.");
  }
  return parsed.SERVICE_ROLE_KEY as string;
}

test("gestiona portadas, revisiones, formatos y enlaces privados", async ({
  request,
  page,
}) => {
  const owner = await organizerSession();
  const event = eventFixture(owner.ownerId);
  const other = eventFixture();
  const admin = createClient(owner.url, localStorageKey(owner.url), {
    auth: { persistSession: false },
  });
  const storage = admin.storage.from(bucket);
  const png = await image();
  const jpeg = await image(32, 48, "jpeg");
  const webp = await image(32, 32, "webp");
  const exactBytes = sizedPng(png, 5_000_000);
  const publicId = sqlLiteral(event.id);

  try {
    await openOrganizer(page);
    await eventCard(page, event.title)
      .getByRole("button", { name: "Editar" })
      .click();
    const editor = page.locator("form").filter({
      has: page.getByRole("heading", { name: "Portada del evento" }),
    });
    const alt = editor.getByLabel("Texto alternativo");
    await editor.locator('input[type="file"]').setInputFiles({
      name: "portada.png",
      mimeType: "image/png",
      buffer: png,
    });
    await alt.fill("  Escenario con luces violetas  ");
    await editor.getByRole("button", { name: "Guardar portada" }).click();
    const feedback = editor.locator('[aria-live="polite"]');
    await expect(feedback).toHaveText("Cambios de portada guardados.");

    const initial = (await publicCover(request, event.id))!;
    expect(initial.altText).toBe("Escenario con luces violetas");
    const current = await state(request, event.id, owner.token);
    expect(current.body.cover).toEqual({ altText: initial.altText });
    expect(current.etag).toBe(`"${current.body.revision}"`);
    const auth = {
      "Authorization": `Bearer ${owner.token}`,
      "If-Match": current.etag,
    };

    const publicDownload = await request.get(initial.url, {
      headers: { "If-None-Match": "*" },
    });
    expect(publicDownload.status()).toBe(200);
    expect(publicDownload.headers()["cache-control"]).toBe("no-store");
    expect((await publicDownload.body()).equals(png)).toBe(true);
    const token = initial.url.split("/").at(-1)!;
    const publicStorage = createClient(owner.url, owner.key).storage.from(
      bucket,
    );
    expect(Boolean((await publicStorage.download(token)).error)).toBe(true);

    expect((await request.get(coverRoute(event.id))).status()).toBe(401);
    expect(
      (
        await request.put(coverRoute(event.id), {
          headers: { Authorization: auth.Authorization },
          data: png,
        })
      ).status(),
    ).toBe(428);
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const denied = await request.fetch(coverRoute(other.id), {
        method,
        headers: auth,
        data: method === "DELETE" ? undefined : png,
      });
      expect(denied.status()).toBe(404);
    }
    expect(
      (
        await request.patch(coverRoute(event.id), {
          headers: auth,
          data: { altText: 42 },
        })
      ).status(),
    ).toBe(400);

    const canvas = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
    const frame = Buffer.from([
      0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 10,
      0, 0,
    ]);
    const secondFrame = Buffer.from(frame);
    secondFrame.writeUInt32BE(1);
    const apng = Buffer.concat([
      png.subarray(0, 8),
      pngChunk("IHDR", canvas),
      pngChunk("acTL", Buffer.from([0, 0, 0, 2, 0, 0, 0, 0])),
      pngChunk("fcTL", frame),
      pngChunk("IDAT", deflateSync(Buffer.from([0, 160, 140, 240]))),
      pngChunk("fcTL", secondFrame),
      pngChunk(
        "fdAT",
        Buffer.concat([
          Buffer.from([0, 0, 0, 2]),
          deflateSync(Buffer.from([0, 36, 36, 36])),
        ]),
      ),
      pngChunk("IEND", Buffer.alloc(0)),
    ]);
    const frames = [
      await image(12, 12),
      await sharp({
        create: { width: 12, height: 12, channels: 3, background: "#212121" },
      })
        .png()
        .toBuffer(),
    ];
    const animatedWebp = await sharp(frames, { join: { animated: true } })
      .webp()
      .toBuffer();
    const invalid: Array<[Buffer, number]> = [
      [Buffer.from("not an image"), 415],
      [png.subarray(0, -12), 422],
      [jpeg.subarray(0, -2), 422],
      [webp.subarray(0, -2), 422],
      [apng, 415],
      [animatedWebp, 415],
      [sizedPng(png, 5_000_001), 413],
    ];
    for (const [bytes, status] of invalid) {
      expect(
        (
          await upload(request, event.id, owner.token, current.etag, bytes)
        ).status(),
      ).toBe(status);
    }
    expect(await publicCover(request, event.id)).toEqual(initial);

    const edited = await request.patch(coverRoute(event.id), {
      headers: auth,
      data: { altText: "Nueva descripción" },
    });
    expect(edited.status()).toBe(200);
    expect(await publicCover(request, event.id)).toEqual({
      ...initial,
      altText: "Nueva descripción",
    });
    await alt.fill("Texto de pestaña anterior");
    await editor.getByRole("button", { name: "Guardar portada" }).click();
    await expect(feedback).toContainText("La portada cambió");
    await editor.getByRole("button", { name: "Recargar portada" }).click();
    await expect(alt).toHaveValue("Nueva descripción");
    await alt.clear();
    await editor.getByRole("button", { name: "Guardar portada" }).click();
    await expect(feedback).toHaveText("Cambios de portada guardados.");

    const title = `${event.title} actualizado`;
    runSql(
      `update public.events set title = ${sqlLiteral(title)} where id = ${publicId};`,
    );
    expect(await publicCover(request, event.id)).toEqual({
      url: initial.url,
      altText: title,
    });
    for (const url of ["/", publicRoute(event.id)]) {
      await page.goto(url);
      const surface =
        url === "/" ? eventCard(page, title) : page.locator("main");
      await surface.locator("[data-event-cover]").scrollIntoViewIfNeeded();
      const cover = page.getByRole("img", { name: title, exact: true });
      await expect(cover).toBeVisible();
    }

    const beforeFailure = await state(request, event.id, owner.token);
    const bucketLimits = runSql(
      `select allowed_mime_types::text from storage.buckets where id = '${bucket}';`,
    );
    try {
      runSql(
        `update storage.buckets set allowed_mime_types = array['image/png'] where id = '${bucket}';`,
      );
      expect(
        (
          await upload(request, event.id, owner.token, beforeFailure.etag, jpeg)
        ).status(),
      ).toBe(503);
    } finally {
      runSql(
        `update storage.buckets set allowed_mime_types = ${sqlLiteral(bucketLimits)}::text[] where id = '${bucket}';`,
      );
    }
    expect(await state(request, event.id, owner.token)).toEqual(beforeFailure);
    let currentEtag = beforeFailure.etag;
    for (const [valid, mime] of [
      [jpeg, "image/jpeg"],
      [webp, "image/webp"],
      [exactBytes, "image/png"],
    ] as const) {
      const write = await upload(
        request,
        event.id,
        owner.token,
        currentEtag,
        valid,
      );
      expect(write.status()).toBe(200);
      currentEtag = write.headers().etag;
      const next = (await publicCover(request, event.id))!;
      const binary = await request.get(next.url);
      expect(binary.status()).toBe(200);
      expect(binary.headers()["content-type"]).toBe(mime);
      expect((await binary.body()).equals(valid)).toBe(true);
    }
    expect(
      (
        await request.get(initial.url, { headers: { "If-None-Match": "*" } })
      ).status(),
    ).toBe(404);

    const latest = (await publicCover(request, event.id))!;
    runSql(`update public.events set status = 'draft' where id = ${publicId};`);
    expect((await request.get(latest.url)).status()).toBe(404);
    runSql(
      `update public.events set status = 'published' where id = ${publicId};`,
    );
    expect((await request.get(latest.url)).status()).toBe(200);
    expect(
      (await storage.remove([latest.url.split("/").at(-1)!])).error,
    ).toBeNull();
    const missing = await request.get(latest.url);
    expect(missing.status()).toBe(404);
    expect(missing.headers()["cache-control"]).toBe("no-store");

    const removed = await request.delete(coverRoute(event.id), {
      headers: { ...auth, "If-Match": currentEtag },
    });
    expect(removed.status()).toBe(200);
    expect(await publicCover(request, event.id)).toBeNull();
    const repeated = await request.delete(coverRoute(event.id), {
      headers: { ...auth, "If-Match": removed.headers().etag },
    });
    expect(await repeated.json()).toEqual(await removed.json());
    expect(
      (
        await request.patch(coverRoute(event.id), {
          headers: { ...auth, "If-Match": removed.headers().etag },
          data: { altText: null },
        })
      ).status(),
    ).toBe(409);
  } finally {
    cleanEventFixture(event);
    cleanEventFixture(other);
    await reconcileEventCovers(admin, bucket);
  }
});

test("mantiene la reserva, el foco y la geometría durante la carga y el fallo", async ({
  request,
  page,
}, testInfo) => {
  const owner = await organizerSession();
  const events = Array.from({ length: 4 }, () => eventFixture(owner.ownerId));
  const widths = [48, 24, 48];
  const heights = [24, 48, 48];
  const titles = [
    "Sesión acústica",
    "Festival al aire libre",
    "Noche de cine",
    "Mercado creativo",
  ];
  const fixtureId = randomBytes(3).toString("hex");
  const detail = Buffer.alloc(48 * 48 * 3);
  for (let i = 0; i < detail.length; i += 3) {
    detail[i] = (i * 31) % 256;
    detail[i + 1] = (i * 7) % 256;
    detail[i + 2] = (i * 19) % 256;
  }
  const fixtures = [
    await image(widths[0], heights[0]),
    await image(widths[1], heights[1], "png", "#33334a"),
    await sharp(detail, {
      raw: { width: widths[2], height: heights[2], channels: 3 },
    })
      .png()
      .toBuffer(),
  ];
  const covers = [];
  const emails: string[] = [];
  const mailServer = createServer(async (incoming, response) => {
    let body = "";
    for await (const chunk of incoming) body += chunk;
    emails.push(JSON.parse(body).to[0]);
    response
      .writeHead(200, { "Content-Type": "application/json" })
      .end('{"id":"cover-e2e-email"}');
  });
  mailServer.listen(4317, "127.0.0.1");

  try {
    await once(mailServer, "listening");
    for (const [index, event] of events.entries()) {
      const id = sqlLiteral(event.id);
      event.title = `${titles[index]} · ${fixtureId}`;
      runSql(`
        update public.events set status = 'draft' where id = ${id};
        delete from public.ticket_types where event_id = ${id} and name <> 'General';
        update public.events set max_capacity = 1, status = 'published', title = ${sqlLiteral(event.title)},
          starts_at = now() + interval '15 minutes' where id = ${id};
      `);
      if (index < fixtures.length) {
        const current = await state(request, event.id, owner.token);
        const write = await upload(
          request,
          event.id,
          owner.token,
          current.etag,
          fixtures[index],
          `Portada ${index}`,
        );
        expect(write.status()).toBe(200);
        covers.push((await publicCover(request, event.id))!);
      }
    }

    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const path of ["/", publicRoute(events[0].id)]) {
        let finish!: () => void;
        const resume = new Promise<void>((resolve) => {
          finish = resolve;
        });
        let begin!: () => void;
        const started = new Promise<void>((resolve) => {
          begin = resolve;
        });
        const pattern = `**${covers[0].url}`;
        await page.route(pattern, async (route) => {
          begin();
          await resume;
          if (width === 375) await route.abort();
          else await route.continue();
        });
        try {
          await page.goto(path, { waitUntil: "domcontentloaded" });
          const landing = path === "/";
          const card = landing
            ? eventCard(page, events[0].title)
            : page.locator("main");
          const area = card.locator("[data-event-cover]");
          await area.scrollIntoViewIfNeeded();
          await started;
          const bounds = (await area.boundingBox())!;
          const cardHeight = landing
            ? (await card.boundingBox())!.height
            : null;
          const target = landing
            ? card.getByRole("link", { name: "Ver opciones de entrada" })
            : page.getByRole("button", { name: "Confirmar registro" });
          expect(
            await target.evaluate(
              (element) => element.getBoundingClientRect().height,
            ),
          ).toBeGreaterThanOrEqual(44);
          const position = await target.evaluate(
            (element) => element.getBoundingClientRect().top + scrollY,
          );
          expect(bounds.width).toBeLessThanOrEqual(480);
          expect(bounds.width / bounds.height).toBeCloseTo(16 / 9, 2);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBe(width);
          await expect(area.getByRole("img")).toHaveCount(0);
          const capture = `cover-${landing ? "cartelera" : "registro"}-${width}`;
          await page.screenshot({
            path: testInfo.outputPath(`${capture}-loading.png`),
          });
          await new Promise((resolve) => setTimeout(resolve, 3_050));
          finish();
          if (width === 375) {
            await expect(area.locator("img")).toBeHidden();
            if (!landing) {
              const jump = page.getByRole("link", { name: "Ir al formulario" });
              await jump.focus();
              await page.keyboard.press("Enter");
              await expect(
                page.getByRole("heading", { name: "Datos del asistente" }),
              ).toBeFocused();
              await page.keyboard.press("Tab");
              await expect(page.getByLabel("Tipo de entrada")).toBeFocused();
            }
          } else {
            const img = area.getByRole("img", { name: "Portada 0" });
            await expect(img).toBeVisible();
            expect(
              await img.evaluate(
                (element) => getComputedStyle(element).objectFit,
              ),
            ).toBe("contain");
            if (landing) {
              await expect(
                page.getByRole("img", { name: "Portada 1" }),
              ).toBeVisible();
              await expect(
                page.getByRole("img", { name: "Portada 2" }),
              ).toBeVisible();
              const columns = await card.evaluate(
                (element) =>
                  getComputedStyle(
                    element.parentElement!,
                  ).gridTemplateColumns.split(" ").length,
              );
              expect(columns).toBe(3);
            }
          }
          expect(
            await target.evaluate(
              (element) => element.getBoundingClientRect().top + scrollY,
            ),
          ).toBe(position);
          expect(
            await area.evaluate(
              (element) => element.getBoundingClientRect().height,
            ),
          ).toBe(bounds.height);
          if (cardHeight !== null)
            expect((await card.boundingBox())!.height).toBe(cardHeight);
          await page.screenshot({
            path: testInfo.outputPath(`${capture}.png`),
          });
        } finally {
          finish();
          await page.unroute(pattern);
        }
      }
    }

    for (const event of [events[0], events[3]]) {
      const path = registerRoute(event.id);
      const before = await (await request.get(path)).json();
      const ticket = before.ticketTypes[0];
      expect(ticket.remainingCapacity).toBe(1);
      const email = `attendee-${event.id}@example.test`;
      const first = await request.post(path, {
        data: { ticketTypeId: ticket.id, name: "Asistente", email },
      });
      expect(first.status()).toBe(201);
      expect((await first.json()).emailStatus).toBe("sent");
      const second = await request.post(path, {
        data: {
          ticketTypeId: ticket.id,
          name: "Otra persona",
          email: `x-${email}`,
        },
      });
      expect(second.status()).toBe(409);
      const after = await (await request.get(path)).json();
      expect(after.ticketTypes[0].remainingCapacity).toBe(0);
      expect(
        runSql(
          `select count(*) from public.tickets t join public.registrations r on r.id=t.registration_id where r.event_id=${sqlLiteral(event.id)};`,
        ),
      ).toBe("1");
      expect(emails.filter((recipient) => recipient === email)).toHaveLength(1);
      if (after.event.cover)
        expect((await request.get(after.event.cover.url)).status()).toBe(200);
      await page.goto(publicRoute(event.id));
      await expect(
        page.getByRole("heading", { name: "No quedan lugares disponibles" }),
      ).toBeVisible();
      await page.goto("/");
      await expect(
        eventCard(page, event.title).getByText(
          "Sin entradas disponibles en este momento",
        ),
      ).toBeVisible();
    }
  } finally {
    mailServer.close();
    for (const event of events) cleanEventFixture(event);
    const admin = createClient(owner.url, localStorageKey(owner.url), {
      auth: { persistSession: false },
    });
    await reconcileEventCovers(admin, bucket);
  }
});

test("revoca en el cierre por zona y reconcilia retiros fallidos y cargas tardías", async ({
  request,
}) => {
  const owner = await organizerSession();
  const key = localStorageKey(owner.url);
  const options = { auth: { persistSession: false } };
  const admin = createClient(owner.url, key, options);
  const storage = admin.storage.from(bucket);
  const zones = ["America/Argentina/Buenos_Aires", "America/New_York"];
  const events = zones.map(() => eventFixture(owner.ownerId));
  const bytes = await image();

  try {
    const covers = [];
    for (const [index, event] of events.entries()) {
      const id = sqlLiteral(event.id);
      runSql(`update public.events set time_zone = ${sqlLiteral(zones[index])}, registration_closes_at =
        (date_trunc('day', now() at time zone 'UTC') + interval '2 days 19 hours')
        at time zone ${sqlLiteral(zones[index])} where id = ${id};`);
      const current = await state(request, event.id, owner.token);
      const write = await upload(
        request,
        event.id,
        owner.token,
        current.etag,
        bytes,
      );
      expect(write.status()).toBe(200);
      covers.push((await publicCover(request, event.id))!);
      expect((await request.get(covers[index].url)).status()).toBe(200);
    }
    const [first, second] = events;
    const closesAt = events.map(({ id }) =>
      runSql(
        `select registration_closes_at from public.events where id = ${sqlLiteral(id)};`,
      ),
    );
    expect(closesAt[0]).not.toBe(closesAt[1]);
    for (const [index, event] of events.entries()) {
      runSql(
        `update public.events set registration_closes_at = statement_timestamp() where id = ${sqlLiteral(event.id)};`,
      );
      expect((await request.get(registerRoute(event.id))).status()).toBe(404);
      expect((await request.get(covers[index].url)).status()).toBe(404);
      const listing = await request.get("/");
      expect(await listing.text()).not.toContain(event.title);
      if (index === 0)
        expect((await request.get(covers[1].url)).status()).toBe(200);
    }

    const firstToken = covers[0].url.split("/").at(-1)!;
    const secondToken = covers[1].url.split("/").at(-1)!;
    cleanEventFixture(first);
    const broken = createClient(owner.url, key, {
      ...options,
      global: {
        fetch: (input, init) =>
          init?.method === "DELETE" && String(input).includes("/storage/")
            ? Promise.resolve(
                Response.json(
                  { statusCode: "503", message: "Unavailable" },
                  { status: 503 },
                ),
              )
            : fetch(input, init),
      },
    });
    await expect(reconcileEventCovers(broken, bucket)).rejects.toThrow(
      "Could not remove retired event covers.",
    );
    expect((await storage.download(firstToken)).error).toBeNull();
    runSql(`update public.event_cover_objects set next_cleanup_at = statement_timestamp()
      where token = ${sqlLiteral(firstToken)} and status = 'retired';`);

    const late = randomBytes(32).toString("hex");
    const latest = await state(request, second.id, owner.token);
    const candidate = await admin.rpc("register_event_cover_candidate", {
      p_event_id: second.id,
      p_user_id: owner.ownerId,
      p_revision: latest.body.revision,
      p_token: late,
    });
    expect(candidate.data).toBe(200);
    runSql(
      `update public.event_cover_objects set expires_at = statement_timestamp() where token = ${sqlLiteral(late)};`,
    );
    await reconcileEventCovers(admin, bucket);
    expect((await storage.download(firstToken)).error).not.toBeNull();
    expect(
      (await storage.upload(late, bytes, { contentType: "image/png" })).error,
    ).toBeNull();
    await reconcileEventCovers(admin, bucket);
    expect((await storage.download(late)).error).not.toBeNull();
    expect((await storage.download(secondToken)).error).toBeNull();
  } finally {
    for (const event of events) cleanEventFixture(event);
    await reconcileEventCovers(admin, bucket);
  }
});

