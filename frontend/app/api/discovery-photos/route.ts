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

export async function GET(request: NextRequest) {
  const path = request.nextUrl.searchParams.get("path");

  // Storage object paths are opaque identifiers, never filesystem paths.
  // Keep the accepted shape narrow and let the database authorize the exact path.
  if (
    !path ||
    path.length > 300 ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.split("/").length !== 2 ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9._-]+$/.test(path)
  ) {
    return unavailable();
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) return unavailable();

  // The public RPC only returns whether this caller's live Auth session exists.
  const { data: sessionIsActive, error: sessionError } = await supabase.rpc(
    "session_is_active"
  );
  if (sessionError || sessionIsActive !== true) return unavailable();

  // Re-check consent, owner state, viewer state, blocks and publication for
  // every request. Never trust a path merely because discovery returned it earlier.
  const { data: canView, error: permissionError } = await supabase.rpc(
    "can_view_profile_photo",
    { object_name: path }
  );
  if (permissionError || canView !== true) return unavailable();

  // Storage RLS is a second independent authorization boundary.
  const { data: file, error: downloadError } = await supabase.storage
    .from("photos")
    .download(path);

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
