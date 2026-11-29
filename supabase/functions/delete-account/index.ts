import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function isSafeOwnedPath(path: unknown, userId: string): path is string {
  if (typeof path !== "string" || !path.startsWith(userId + "/")) return false;
  const segments = path.split("/");
  return (
    segments.length >= 2 &&
    segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..") &&
    !path.startsWith("/")
  );
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Method not allowed" });
  }

  const authorization = request.headers.get("Authorization") ?? "";
  const tokenMatch = authorization.match(/^Bearer\\s+(.+)$/i);
  if (!tokenMatch) {
    return jsonResponse(401, { error: "Authentication required" });
  }

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return jsonResponse(400, { error: "Invalid JSON body" });
  }

  if (
    parsedBody === null ||
    typeof parsedBody !== "object" ||
    Array.isArray(parsedBody)
  ) {
    return jsonResponse(400, { error: "JSON body must be an object" });
  }

  const body = parsedBody as { confirmation?: unknown };
  const confirmation =
    typeof body.confirmation === "string" ? body.confirmation.trim().toLowerCase() : "";
  if (confirmation !== "delete" && confirmation !== "excluir") {
    return jsonResponse(400, { error: "Deletion confirmation is required" });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publicKey =
    Deno.env.get("SUPABASE_ANON_KEY") ??
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !publicKey || !serviceRoleKey) {
    return jsonResponse(500, { error: "Server configuration is incomplete" });
  }

  // Validate the caller's JWT with Supabase Auth. Never trust a user ID from the body.
  const authClient = createClient(supabaseUrl, publicKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(
    tokenMatch[1],
  );
  if (authError || !authData.user) {
    return jsonResponse(401, { error: "Invalid or expired session" });
  }

  // Administrative credentials are used only inside this server-side function.
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const userId = authData.user.id;

  try {
    const { data: profile, error: profileError } = await admin
      .from("people")
      .select("id, data")
      .eq("user_id", userId)
      .maybeSingle();

    if (profileError) throw new Error("Could not safely read the account profile");

    const paths = new Set<string>();

    if (profile) {
      const { data: photoRows, error: photosError } = await admin
        .from("profile_photos")
        .select("path")
        .eq("profile_id", profile.id);

      if (photosError) throw new Error("Could not safely read profile photo records");

      for (const row of photoRows ?? []) {
        if (row.path) paths.add(row.path);
      }

      const legacyPhotos = profile.data?.Photos;
      if (Array.isArray(legacyPhotos)) {
        for (const path of legacyPhotos) {
          if (path) paths.add(path);
        }
      }
    }

    const allPaths = [...paths];
    if (allPaths.some((path) => !isSafeOwnedPath(path, userId))) {
      return jsonResponse(409, {
        error: "A photo path failed ownership validation; no account was deleted",
      });
    }

    // Storage remove accepts up to 1000 paths per request. Smaller batches
    // keep each request manageable; retries can safely re-submit the same paths.
    for (let index = 0; index < allPaths.length; index += 100) {
      const batch = allPaths.slice(index, index + 100);
      const { error: storageError } = await admin.storage
        .from("photos")
        .remove(batch);
      if (storageError) {
        throw new Error("Could not remove all account photos");
      }
    }

    // Deleting the Auth identity triggers the configured people.user_id cascade.
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) throw new Error("Could not delete the authenticated account");

    return jsonResponse(200, { success: true });
  } catch {
    return jsonResponse(500, {
      error: "Account deletion could not be completed; the Auth identity was not confirmed deleted",
    });
  }
});
