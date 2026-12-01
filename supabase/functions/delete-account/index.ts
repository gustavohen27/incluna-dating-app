import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { listOwnedStoragePaths } from "./storage_inventory.ts";
import { AccountDeletionError, deleteAccountData } from "./account_deletion.ts";
import { retryOnLockTimeout } from "./deletion_lock.ts";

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
  const confirmation = typeof body.confirmation === "string"
    ? body.confirmation.trim().toLowerCase()
    : "";
  if (confirmation !== "delete" && confirmation !== "excluir") {
    return jsonResponse(400, { error: "Deletion confirmation is required" });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY") ??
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

  // A signed access JWT can outlive a revoked Auth session. Ask the database
  // to validate its session_id against auth.sessions before allowing deletion.
  const sessionClient = createClient(supabaseUrl, publicKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: { Authorization: `Bearer ${tokenMatch[1]}` },
    },
  });
  const { data: sessionIsActive, error: sessionError } = await sessionClient
    .rpc("session_is_active");
  if (sessionError || sessionIsActive !== true) {
    return jsonResponse(401, { error: "Invalid or revoked session" });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const userId = authData.user.id;
  try {
    await deleteAccountData(userId, {
      async beginDeletion(id) {
        await retryOnLockTimeout(async () => {
          const { data, error } = await admin
            .from("account_deletion_state")
            .update({
              status: "deleting",
              deletion_started_at: new Date().toISOString(),
            })
            .eq("user_id", id)
            .eq("status", "active")
            .select("user_id")
            .maybeSingle();

          if (error) throw error;
          if (data) return;

          // A previous attempt may already have committed the deletion lock.
          const { data: existing, error: lookupError } = await admin
            .from("account_deletion_state")
            .select("user_id, status")
            .eq("user_id", id)
            .maybeSingle();

          if (lookupError) throw lookupError;
          if (existing?.status === "deleting") return;
          throw new Error("Account deletion state is missing or invalid");
        });
      },
      async getProfile(id) {
        const { data, error } = await admin
          .from("people")
          .select("id, data")
          .eq("user_id", id)
          .maybeSingle();
        if (error) throw error;
        return data;
      },
      async getPhotoPaths(profileId) {
        const { data, error } = await admin
          .from("profile_photos")
          .select("path")
          .eq("profile_id", profileId);
        if (error) throw error;
        return (data ?? []).map((row) => row.path).filter(
          (path): path is string => typeof path === "string",
        );
      },
      async listStoragePaths(id) {
        return await listOwnedStoragePaths(admin.storage.from("photos"), id);
      },
      async removeStoragePaths(paths) {
        const { error } = await admin.storage.from("photos").remove(paths);
        if (error) throw error;
      },
      async deleteProfile(profileId) {
        const { error } = await admin
          .from("people")
          .delete()
          .eq("id", profileId);
        if (error) throw error;
      },
      async deleteAuthUser(id) {
        const { error } = await admin.auth.admin.deleteUser(id);
        if (error) throw error;
      },
    });

    return jsonResponse(200, { success: true });
  } catch (error) {
    const deletionError = error instanceof AccountDeletionError
      ? error
      : new AccountDeletionError("unknown", "Unexpected deletion failure");
    const details = (deletionError.originalError ?? error) as {
      name?: unknown;
      code?: unknown;
      status?: unknown;
    };
    console.error("delete-account failed", {
      stage: deletionError.stage,
      errorName: typeof details?.name === "string"
        ? details.name
        : "UnknownError",
      errorCode: typeof details?.code === "string" ? details.code : null,
      errorStatus: typeof details?.status === "number" ? details.status : null,
    });

    return jsonResponse(deletionError.status, {
      error: deletionError.status === 409
        ? deletionError.message
        : "Account deletion could not be completed. Check server logs before retrying.",
      stage: deletionError.stage,
    });
  }
});
