import type { SupabaseClient } from "@supabase/supabase-js";

type CleanupClaim = { token: string; leaseUntil: string };

export async function reconcileEventCovers(client: SupabaseClient, bucket: string, limit = 20) {
  const { data, error } = await client.rpc("claim_event_cover_cleanup", { p_limit: limit });
  if (error || !Array.isArray(data)) throw new Error("Could not claim event cover cleanup.");

  const claims = data as CleanupClaim[];
  if (!claims.length) return 0;
  const tokens = claims.map(({ token }) => token);
  const { error: storageError } = await client.storage.from(bucket).remove(tokens);
  if (storageError) throw new Error("Could not remove retired event covers.");

  const { error: completionError } = await client.rpc("complete_event_cover_cleanup", {
    p_tokens: tokens,
    p_leases: claims.map(({ leaseUntil }) => leaseUntil),
  });
  if (completionError) throw new Error("Could not complete event cover cleanup.");
  return claims.length;
}
