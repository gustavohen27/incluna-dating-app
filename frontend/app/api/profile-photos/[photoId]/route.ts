import { NextResponse, type NextRequest } from "next/server";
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

  const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
  const profile = (profileRows ?? [])[0] as { id: number } | undefined;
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

  // Private photos are intentionally unavailable through the user-facing
  // Storage policy. After verifying the live session, profile ownership,
  // metadata ownership, and UUID-prefixed path above, use the server-only
  // client to read this exact owner's object.
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return unavailable();
  }

  const { data: file, error: downloadError } = await admin.storage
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


export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ photoId: string }> }
) {
  const origin = request.headers.get("origin");
  const requestHost = request.headers.get("host");
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const requestProtocol = forwardedProto
    ? `${forwardedProto}:`
    : request.nextUrl.protocol;

  // Compare against the public host/protocol supplied by the incoming request.
  // request.nextUrl.origin may reflect an internal proxy URL on hosted platforms.
  try {
    const originUrl = origin ? new URL(origin) : null;
    if (
      !originUrl ||
      !requestHost ||
      originUrl.host.toLowerCase() !== requestHost.toLowerCase() ||
      originUrl.protocol !== requestProtocol
    ) {
      return new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
  } catch {
    return new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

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

  const { data: sessionIsActive, error: sessionError } = await supabase.rpc("session_is_active");
  if (sessionError || sessionIsActive !== true) return unavailable();

  const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
  const profile = (profileRows ?? [])[0] as { id: number } | undefined;
  if (profileError || !profile) return unavailable();

  const { data: photo, error: photoError } = await supabase
    .from("profile_photos")
    .select("id,path")
    .eq("id", photoId)
    .eq("profile_id", profile.id)
    .maybeSingle();
  if (photoError || !photo || !photo.path.startsWith(user.id + "/")) return unavailable();

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: "Photo deletion is not configured on the server." }, { status: 503 });
  }

  // Remove the object first. If metadata deletion fails, retry is safe:
  // Storage removal is idempotent and the still-present row remains owner-only.
  const pathParts = photo.path.split("/");
  const objectName = pathParts.pop();
  const folder = pathParts.join("/");
  if (!objectName || !folder || folder !== user.id) return unavailable();

  const { error: storageError } = await admin.storage.from("photos").remove([photo.path]);
  if (storageError) {
    return NextResponse.json({ error: "Could not remove the photo file." }, { status: 500 });
  }

  // Do not delete the database reference merely because Storage.remove returned
  // no error: confirm the exact object is absent from the owner's folder.
  const { data: remainingObjects, error: verifyStorageError } = await admin.storage
    .from("photos")
    .list(folder, { search: objectName, limit: 100 });
  if (verifyStorageError || remainingObjects?.some((item) => item.name === objectName)) {
    return NextResponse.json(
      { error: "Storage did not confirm that the file was removed. The record was preserved so you can try again." },
      { status: 503 }
    );
  }

  const { data: deletedPhoto, error: deleteError } = await admin
    .from("profile_photos")
    .delete()
    .eq("id", photoId)
    .eq("profile_id", profile.id)
    .eq("path", photo.path)
    .select("id")
    .maybeSingle();

  if (deleteError || !deletedPhoto) {
    return NextResponse.json(
      { error: "The file was removed, but the record still needs to be finalized. Please try deleting it again." },
      { status: 503 }
    );
  }

  return NextResponse.json({ success: true }, {
    status: 200,
    headers: { "Cache-Control": "private, no-store, max-age=0, must-revalidate" },
  });
}
