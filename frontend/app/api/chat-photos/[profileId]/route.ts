import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

function unavailable() {
  return new NextResponse(null, {
    status: 404,
    headers: {
      "Cache-Control": "private, no-store, max-age=0, must-revalidate",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ profileId: string }> }
) {
  const { profileId: rawProfileId } = await params;
  if (!/^[1-9][0-9]{0,18}$/.test(rawProfileId)) return unavailable();

  const profileId = Number(rawProfileId);
  if (!Number.isSafeInteger(profileId)) return unavailable();

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return unavailable();

  const { data: sessionIsActive, error: sessionError } = await supabase.rpc("session_is_active");
  if (sessionError || sessionIsActive !== true) return unavailable();

  // This RPC returns a path only while the caller has an active Match with
  // this profile, both accounts are active, and the owner has public-photo consent.
  const { data: path, error: permissionError } = await supabase.rpc(
    "conversation_profile_photo_path",
    { p_profile_id: profileId }
  );
  if (permissionError || typeof path !== "string") return unavailable();

  // The database authorization is authoritative; keep an additional narrow
  // path check before using the server-only Storage client.
  const parts = path.split("/");
  if (
    parts.length !== 2 ||
    parts[0] === user.id ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parts[0]) ||
    !/^[A-Za-z0-9._-]{1,180}$/.test(parts[1]) ||
    parts[1] === "." ||
    parts[1] === ".."
  ) {
    // The photo belongs to the other participant, so its UUID folder must
    // be a valid owner UUID rather than the viewer's UUID specifically.
    return unavailable();
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return unavailable();
  }

  const { data: file, error: downloadError } = await admin.storage.from("photos").download(path);
  if (downloadError || !file) return unavailable();

  const body = await file.arrayBuffer();
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(body.byteLength),
      "Cache-Control": "private, no-store, max-age=0, must-revalidate",
      "Pragma": "no-cache",
      "Expires": "0",
      "Vary": "Cookie, Authorization",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
