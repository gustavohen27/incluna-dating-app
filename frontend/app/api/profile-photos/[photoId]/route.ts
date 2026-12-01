import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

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
  _request: NextRequest,
  { params }: { params: Promise<{ photoId: string }> }
) {
  const { photoId: rawPhotoId } = await params;
  if (!/^[1-9][0-9]{0,18}$/.test(rawPhotoId)) return unavailable();

  const photoId = Number(rawPhotoId);
  if (!Number.isSafeInteger(photoId)) return unavailable();

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) return unavailable();

  // A JWT can remain cryptographically valid after its Auth session is
  // revoked. Check the live session before every image response.
  const { data: sessionIsActive, error: sessionError } = await supabase.rpc(
    "session_is_active"
  );
  if (sessionError || sessionIsActive !== true) return unavailable();

  const { data: profile, error: profileError } = await supabase
    .from("people")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError || !profile) return unavailable();

  // RLS limits this lookup to the signed-in user's own photo records.
  const { data: photo, error: photoError } = await supabase
    .from("profile_photos")
    .select("path")
    .eq("id", photoId)
    .eq("profile_id", profile.id)
    .maybeSingle();

  if (photoError || !photo || !photo.path.startsWith(user.id + "/")) {
    return unavailable();
  }

  // Storage RLS independently checks the current session and ownership.
  const { data: file, error: downloadError } = await supabase.storage
    .from("photos")
    .download(photo.path);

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
