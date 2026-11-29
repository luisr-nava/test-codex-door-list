import { createClient } from "@supabase/supabase-js";
import { eventCoverBucket } from "../lib/event-covers/limits.ts";
import { reconcileEventCovers } from "../lib/event-covers/reconcile.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function main() {
  if (!url || !key) throw new Error("Configurá la URL de Supabase y la credencial privada de Storage.");
  const batchSize = 100;
  let total = 0;
  let count;
  do {
    const signal = AbortSignal.timeout(30_000);
    const client = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: (input, init) => fetch(input, { ...init, signal }) },
    });
    count = await reconcileEventCovers(client, eventCoverBucket, batchSize);
    total += count;
  } while (count === batchSize);
  console.log(`Portadas procesadas para retiro: ${total}.`);
}

main().catch(() => {
  console.error("No se pudo completar el retiro de portadas. Verificá la configuración y volvé a intentarlo.");
  process.exitCode = 1;
});
