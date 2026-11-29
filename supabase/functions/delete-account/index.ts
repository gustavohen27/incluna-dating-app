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

async function listOwnedStoragePaths(
  admin: ReturnType<typeof createClient>,
  userId: string,
): Promise<string[]> {
  const paths = new Set<string>();
  const visitedFolders = new Set<string>();
  const bucket = admin.storage.from("photos");

  async function walk(folderPath: string, depth: number): Promise<void> {
    if (depth > 20) {
      throw new Error("Storage folder nesting limit exceeded");
    }
    if (visitedFolders.has(folderPath)) return;
    visitedFolders.add(folderPath);

    let offset = 0;
    while (true) {
      const { data, error } = await bucket.list(folderPath, {
        limit: 100,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error) throw error;

      const entries = data ?? [];
      for (const entry of entries) {
        if (
          typeof entry.name !== "string" ||
          entry.name.length === 0 ||
          entry.name.includes("/") ||
          entry.name === "." ||
          entry.name === ".."
        ) {
          throw new Error("Storage listing returned an invalid entry name");
        }

        const entryPath = `${folderPath}/${entry.name}`;
        if (entry.id === null) {
          await walk(entryPath, depth + 1);
        } else {
          paths.add(entryPath);
        }
      }

      if (entries.length < 100) break;
      offset += entries.length;
    }
  }

  await walk(userId, 0);
  return [...paths];
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Method not allowed" });
  }

  const authorization = request.headers.get("Authorization") ?? "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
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

  const authClient = createClient(supabaseUrl, publicKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(
    tokenMatch[1],
  );
  if (authError || !authData.user) {
    return jsonResponse(401, { error: "Invalid or expired session" });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const userId = authData.user.id;
  let stage = "profile_lookup";

  try {
    const { data: profile, error: profileError } = await admin
      .from("people")
      .select("id, data")
      .eq("user_id", userId)
      .maybeSingle();

    if (profileError) throw profileError;

    const paths = new Set<string>();

    if (profile) {
      stage = "photo_records_lookup";
      const { data: photoRows, error: photosError } = await admin
        .from("profile_photos")
        .select("path")
        .eq("profile_id", profile.id);

      if (photosError) throw photosError;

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

    // Inventory the user's entire Storage folder as well as database references.
    // This also finds objects left behind by interrupted uploads or earlier cleanup failures.
    stage = "storage_inventory";
    const storagePaths = await listOwnedStoragePaths(admin, userId);
    for (const path of storagePaths) paths.add(path);

    const allPaths = [...paths];
    if (allPaths.some((path) => !isSafeOwnedPath(path, userId))) {
      return jsonResponse(409, {
        error: "A photo path failed ownership validation; no account records were deleted",
      });
    }

    stage = "storage_cleanup";
    for (let index = 0; index < allPaths.length; index += 100) {
      const batch = allPaths.slice(index, index + 100);
      const { error: storageError } = await admin.storage
        .from("photos")
        .remove(batch);
      if (storageError) throw storageError;
    }

    // people.user_id has no FK to auth.users, so remove the profile explicitly.
    // Its declared foreign keys handle dependent likes, blocks, photos and reports.
    if (profile) {
      stage = "profile_delete";
      const { error: profileDeleteError } = await admin
        .from("people")
        .delete()
        .eq("id", profile.id);
      if (profileDeleteError) throw profileDeleteError;
    }

    // If this step fails, a retry can still authenticate and finish: the profile
    // may already be absent, which is intentionally treated as an idempotent state.
    stage = "auth_delete";
    const { error: authDeleteError } = await admin.auth.admin.deleteUser(userId);
    if (authDeleteError) throw authDeleteError;

    return jsonResponse(200, { success: true });
  } catch (error) {
    const details = error as {
      name?: unknown;
      code?: unknown;
      status?: unknown;
    };
    console.error("delete-account failed", {
      stage,
      errorName: typeof details?.name === "string" ? details.name : "UnknownError",
      errorCode: typeof details?.code === "string" ? details.code : null,
      errorStatus: typeof details?.status === "number" ? details.status : null,
    });

    return jsonResponse(500, {
      error: "Account deletion could not be completed. Check server logs before retrying.",
      stage,
    });
  }
});
