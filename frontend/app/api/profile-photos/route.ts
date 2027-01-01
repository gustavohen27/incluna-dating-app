import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  MAX_PHOTO_BYTES,
  MAX_PROFILE_PHOTOS,
  normalizeProfileImage,
  PhotoImageValidationError,
} from "@/lib/profile-image";

export const runtime = "nodejs";

const MAX_REQUEST_BYTES = 3 * 1024 * 1024;

async function readBoundedBody(
  request: NextRequest,
  maxBytes: number
): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array();

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const requestHost = request.headers.get("host");
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const requestProtocol = forwardedProto ? `${forwardedProto}:` : request.nextUrl.protocol;
  try {
    const originUrl = origin ? new URL(origin) : null;
    if (
      !originUrl ||
      !requestHost ||
      originUrl.host.toLowerCase() !== requestHost.toLowerCase() ||
      originUrl.protocol !== requestProtocol
    ) {
      return jsonError("Request origin is not authorized.", 403);
    }
  } catch {
    return jsonError("Request origin is not authorized.", 403);
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return jsonError("Your session has expired. Please sign in again.", 401);
  }

  const { data: sessionIsActive, error: sessionError } = await supabase.rpc(
    "session_is_active"
  );
  if (sessionError || sessionIsActive !== true) {
    return jsonError("Your session has expired. Please sign in again.", 401);
  }

  const { data: uploadAllowed, error: rateLimitError } = await supabase.rpc(
    "consume_profile_photo_upload_rate_limit"
  );
  if (rateLimitError) {
    return jsonError("Could not verify the upload limit. Please try again later.", 503);
  }
  if (uploadAllowed !== true) {
    return NextResponse.json(
      { error: "You have reached the limit of 10 upload attempts per hour. Please try again later." },
      { status: 429, headers: { "Retry-After": "3600" } }
    );
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null && !/^\d+$/.test(contentLengthHeader)) {
    return jsonError("Invalid request size header.", 400);
  }
  if (contentLengthHeader !== null && Number(contentLengthHeader) > MAX_REQUEST_BYTES) {
    return jsonError("The upload exceeds the allowed limit.", 413);
  }

  let formData: FormData;
  try {
    const boundedBody = await readBoundedBody(request, MAX_REQUEST_BYTES);
    if (boundedBody === null) {
      return jsonError("The upload exceeds the allowed limit.", 413);
    }
    const contentType = request.headers.get("content-type");
    if (!contentType?.toLowerCase().startsWith("multipart/form-data;")) {
      return jsonError("Submit the image using a multipart form.", 400);
    }
    const bodyBuffer = new ArrayBuffer(boundedBody.byteLength);
    new Uint8Array(bodyBuffer).set(boundedBody);
    formData = await new Response(bodyBuffer, {
      headers: { "content-type": contentType },
    }).formData();
  } catch {
    return jsonError("Could not read the uploaded image.", 400);
  }

  const entry = formData.get("file");
  if (!entry || typeof entry === "string" || !("arrayBuffer" in entry)) {
    return jsonError("Upload one image at a time.", 400);
  }
  const file = entry as File;

  if (file.size <= 0 || file.size > MAX_PHOTO_BYTES) {
    return jsonError("The original image must be no larger than 2 MB.", 413);
  }

  const { data: consentActive, error: consentError } = await supabase.rpc(
    "has_active_photo_consent"
  );
  if (consentError || consentActive !== true) {
    return jsonError("Please authorize photo storage and processing before uploading.", 403);
  }

  const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
  const profile = (profileRows ?? [])[0] as { id: number } | undefined;

  if (profileError || !profile) {
    return jsonError("Could not find your profile.", 404);
  }

  const { data: currentPhotos, error: photosError } = await supabase
    .from("profile_photos")
    .select("position, path")
    .eq("profile_id", profile.id)
    .order("position", { ascending: true });

  if (photosError) {
    return jsonError("Could not verify your gallery.", 500);
  }
  if ((currentPhotos?.length ?? 0) >= MAX_PROFILE_PHOTOS) {
    return jsonError("You can have up to six photos.", 409);
  }

  const requestedPositionRaw = formData.get("position");
  let nextPosition: number;
  if (requestedPositionRaw === null) {
    nextPosition = Math.max(-1, ...(currentPhotos ?? []).map((photo) => photo.position)) + 1;
  } else {
    if (typeof requestedPositionRaw !== "string" || !/^[0-5]$/.test(requestedPositionRaw)) {
      return jsonError("The selected photo position is invalid.", 400);
    }
    nextPosition = Number(requestedPositionRaw);
    if ((currentPhotos ?? []).some((photo) => photo.position === nextPosition)) {
      return jsonError("This gallery position is already occupied. Refresh the page and try again.", 409);
    }
  }

  let normalized: Buffer;
  try {
    normalized = await normalizeProfileImage(Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof PhotoImageValidationError) {
      return jsonError(error.message, 422);
    }
    return jsonError("Could not process the image.", 422);
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Photo uploads are not configured on the server yet.", 503);
  }

  const incomingDigest = createHash("sha256").update(normalized).digest("hex");
  for (const existingPhoto of currentPhotos ?? []) {
    const { data: existingFile, error: existingFileError } = await admin.storage
      .from("photos")
      .download(existingPhoto.path);

    // Fail closed: do not accept another image if the existing gallery cannot be checked.
    if (existingFileError || !existingFile) {
      return jsonError("Could not check existing photos. Please try again.", 503);
    }

    const existingBytes = Buffer.from(await existingFile.arrayBuffer());
    const existingDigest = createHash("sha256").update(existingBytes).digest("hex");
    if (existingDigest === incomingDigest) {
      return jsonError("This photo is already in your gallery. Choose a different image.", 409);
    }
  }

  const path = user.id + "/" + crypto.randomUUID() + ".jpg";

  const { error: uploadError } = await admin.storage
    .from("photos")
    .upload(path, normalized, {
      contentType: "image/jpeg",
      cacheControl: "0",
      upsert: false,
    });

  if (uploadError) {
    const { error: cleanupError } = await admin.storage
      .from("photos")
      .remove([path]);
    if (cleanupError) {
      return jsonError("The upload failed, and a temporary file may need to be cleaned up.", 500);
    }
    if (
      uploadError.message.includes("23514") ||
      uploadError.message.toLowerCase().includes("at most 6")
    ) {
      return jsonError("The six-photo limit has been reached.", 409);
    }
    if (uploadError.message.includes("Active photo consent")) {
      return jsonError("Please authorize photo storage and processing before uploading.", 403);
    }
    return jsonError("Could not upload the image. Please try again.", 400);
  }

  const { error: metadataError } = await admin
    .from("profile_photos")
    .insert({
      profile_id: profile.id,
      path,
      is_public: false,
      position: nextPosition,
    });

  if (metadataError) {
    const { error: metadataCleanupError } = await admin
      .from("profile_photos")
      .delete()
      .eq("profile_id", profile.id)
      .eq("path", path);

    if (metadataCleanupError) {
      return jsonError("The image record could not be saved and must be checked before trying again.", 500);
    }

    const { error: storageCleanupError } = await admin.storage
      .from("photos")
      .remove([path]);

    if (storageCleanupError) {
      return jsonError("The record could not be saved, and a temporary file may need to be cleaned up.", 500);
    }

    if (
      metadataError.message.includes("23514") ||
      metadataError.message.toLowerCase().includes("at most 6")
    ) {
      return jsonError("The six-photo limit has been reached.", 409);
    }
    if (metadataError.message.includes("Active photo consent")) {
      return jsonError("Photo consent was revoked before the upload was completed.", 403);
    }
    if (
      metadataError.code === "23505" &&
      (metadataError.message.includes("profile_photos_profile_position_key") ||
        metadataError.details?.includes("(profile_id, position)"))
    ) {
      return jsonError(
        "This gallery position was just occupied. Refresh the gallery and try again.",
        409
      );
    }
    return jsonError("Could not save the uploaded image record.", 400);
  }

  return NextResponse.json(
    { success: true, message: "Photo added as private." },
    { status: 201 }
  );
}
