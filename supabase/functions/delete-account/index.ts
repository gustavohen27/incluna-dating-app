import { createClient } from "npm:@supabase/supabase-js@2.119.2";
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

const MAX_DELETE_REQUEST_BYTES = 4 * 1024;

async function readBoundedJson(
  request: Request,
): Promise<
  | { ok: true; value: unknown }
  | { ok: false; status: 400 | 413 }
> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\\d+$/.test(contentLength)) return { ok: false, status: 400 };
    if (Number(contentLength) > MAX_DELETE_REQUEST_BYTES) {
      return { ok: false, status: 413 };
    }
  }

  if (!request.body) return { ok: false, status: 400 };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_DELETE_REQUEST_BYTES) {
        await reader.cancel();
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400 };
  }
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

  const contentType = request.headers.get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (contentType !== "application/json") {
    return jsonResponse(415, { error: "Submit the confirmation as JSON" });
  }

  const parsedBody = await readBoundedJson(request);
  if (!parsedBody.ok) {
    return jsonResponse(
      parsedBody.status,
      { error: parsedBody.status === 413 ? "Request body is too large" : "Invalid JSON body" },
    );
  }

  if (
    parsedBody.value === null ||
    typeof parsedBody.value !== "object" ||
    Array.isArray(parsedBody.value)
  ) {
    return jsonResponse(400, { error: "JSON body must be an object" });
  }

  const body = parsedBody.value as { confirmation?: unknown };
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
      async beginDeletion(id, workerAttemptId) {
        await retryOnLockTimeout(async () => {
          const now = new Date();
          const leaseUntil = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
          const nowIso = now.toISOString();
          const { data, error } = await admin
            .from("account_deletion_state")
            .update({
              status: "deleting",
              deletion_started_at: nowIso,
              deletion_attempt_id: workerAttemptId,
              deletion_lease_until: leaseUntil,
            })
            .eq("user_id", id)
            .or(`status.eq.active,and(status.eq.deleting,deletion_lease_until.is.null),and(status.eq.deleting,deletion_lease_until.lt.${nowIso})`)
            .select("user_id")
            .maybeSingle();

          if (error) throw error;
          if (data) return;

          const { data: existing, error: lookupError } = await admin
            .from("account_deletion_state")
            .select("user_id, status")
            .eq("user_id", id)
            .maybeSingle();
          if (lookupError) throw lookupError;
          if (existing?.status === "deleting") {
            throw new AccountDeletionError(
              "deletion_lock",
              "Account deletion is already in progress. Please wait and retry.",
              409,
            );
          }
          throw new Error("Account deletion state is missing or invalid");
        });
      },
      async renewDeletionLease(workerAttemptId) {
        const now = new Date();
        const leaseUntil = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
        const { data, error } = await admin
          .from("account_deletion_state")
          .update({ deletion_lease_until: leaseUntil })
          .eq("user_id", userId)
          .eq("status", "deleting")
          .eq("deletion_attempt_id", workerAttemptId)
          .gt("deletion_lease_until", now.toISOString())
          .select("user_id")
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("Deletion lease expired or was superseded");
      },
      async releaseDeletionLease(workerAttemptId) {
        const { error } = await admin
          .from("account_deletion_state")
          .update({
            deletion_attempt_id: null,
            deletion_lease_until: null,
          })
          .eq("user_id", userId)
          .eq("status", "deleting")
          .eq("deletion_attempt_id", workerAttemptId);
        if (error) throw error;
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
      async anonymizeReports(profileId) {
        // Free-text report details may contain personal information about the
        // reporter. Keep the moderation category, but remove that free text.
        const reporterResult = await admin
          .from("reports")
          .update({ details: null })
          .eq("reporter_id", profileId);
        if (reporterResult.error) throw reporterResult.error;

        // The reported profile's display-name snapshot is no longer needed
        // after account deletion. The FK will null reported_id on profile delete.
        const reportedResult = await admin
          .from("reports")
          .update({ reported_name: "Deleted account" })
          .eq("reported_id", profileId);
        if (reportedResult.error) throw reportedResult.error;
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
