import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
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
  try {
    if (!origin || new URL(origin).origin !== request.nextUrl.origin) {
      return jsonError("Origem da requisição não autorizada.", 403);
    }
  } catch {
    return jsonError("Origem da requisição não autorizada.", 403);
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return jsonError("Sua sessão expirou. Entre novamente.", 401);
  }

  // getUser validates the JWT, while this RPC also rejects a still-valid JWT
  // whose underlying Auth session has already been revoked.
  const { data: sessionIsActive, error: sessionError } = await supabase.rpc(
    "session_is_active"
  );
  if (sessionError || sessionIsActive !== true) {
    return jsonError("Sua sessão expirou. Entre novamente.", 401);
  }

  // Count every authenticated attempt before reading/parsing the body or decoding an image.
  // The database counter is atomic across concurrent requests and app instances.
  const { data: uploadAllowed, error: rateLimitError } = await supabase.rpc(
    "consume_profile_photo_upload_rate_limit"
  );
  if (rateLimitError) {
    return jsonError("Não foi possível validar o limite de envios. Tente novamente mais tarde.", 503);
  }
  if (uploadAllowed !== true) {
    return NextResponse.json(
      { error: "Você atingiu o limite de 10 tentativas de envio por hora. Tente novamente mais tarde." },
      { status: 429, headers: { "Retry-After": "3600" } }
    );
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null && !/^\d+$/.test(contentLengthHeader)) {
    return jsonError("Cabeçalho de tamanho da requisição inválido.", 400);
  }
  if (contentLengthHeader !== null && Number(contentLengthHeader) > MAX_REQUEST_BYTES) {
    return jsonError("O envio ultrapassa o limite permitido.", 413);
  }

  let formData: FormData;
  try {
    const boundedBody = await readBoundedBody(request, MAX_REQUEST_BYTES);
    if (boundedBody === null) {
      return jsonError("O envio ultrapassa o limite permitido.", 413);
    }
    const contentType = request.headers.get("content-type");
    if (!contentType?.toLowerCase().startsWith("multipart/form-data;")) {
      return jsonError("Envie a imagem usando um formulário multipart.", 400);
    }
    const bodyBuffer = new ArrayBuffer(boundedBody.byteLength);
    new Uint8Array(bodyBuffer).set(boundedBody);
    formData = await new Response(bodyBuffer, {
      headers: { "content-type": contentType },
    }).formData();
  } catch {
    return jsonError("Não foi possível ler a imagem enviada.", 400);
  }

  const entry = formData.get("file");
  if (!entry || typeof entry === "string" || !("arrayBuffer" in entry)) {
    return jsonError("Envie uma única imagem.", 400);
  }
  const file = entry as File;

  if (file.size <= 0 || file.size > MAX_PHOTO_BYTES) {
    return jsonError("A imagem original deve ter no máximo 2 MB.", 413);
  }

  const { data: consentActive, error: consentError } = await supabase.rpc(
    "has_active_photo_consent"
  );
  if (consentError || consentActive !== true) {
    return jsonError("Autorize o armazenamento e processamento das fotos antes de enviar.", 403);
  }

  const { data: profile, error: profileError } = await supabase
    .from("people")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return jsonError("Não foi possível localizar seu perfil.", 404);
  }

  const { data: currentPhotos, error: photosError } = await supabase
    .from("profile_photos")
    .select("position")
    .eq("profile_id", profile.id)
    .order("position", { ascending: true });

  if (photosError) {
    return jsonError("Não foi possível verificar sua galeria.", 500);
  }
  if ((currentPhotos?.length ?? 0) >= MAX_PROFILE_PHOTOS) {
    return jsonError("Você pode manter no máximo seis fotos.", 409);
  }

  const requestedPositionRaw = formData.get("position");
  let nextPosition: number;
  if (requestedPositionRaw === null) {
    nextPosition = Math.max(-1, ...(currentPhotos ?? []).map((photo) => photo.position)) + 1;
  } else {
    if (typeof requestedPositionRaw !== "string" || !/^[0-5]$/.test(requestedPositionRaw)) {
      return jsonError("O espaço escolhido para a foto não é válido.", 400);
    }
    nextPosition = Number(requestedPositionRaw);
    if ((currentPhotos ?? []).some((photo) => photo.position === nextPosition)) {
      return jsonError("Esse espaço da galeria já está ocupado. Atualize a página e tente novamente.", 409);
    }
  }

  let normalized: Buffer;
  try {
    normalized = await normalizeProfileImage(Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof PhotoImageValidationError) {
      return jsonError(error.message, 422);
    }
    return jsonError("Não foi possível processar a imagem.", 422);
  }

  const path = user.id + "/" + crypto.randomUUID() + ".jpg";

  const { error: uploadError } = await supabase.storage
    .from("photos")
    .upload(path, normalized, {
      contentType: "image/jpeg",
      cacheControl: "0",
      upsert: false,
    });

  if (uploadError) {
    // A transport failure can hide a successful write. Remove the intended
    // path as a best-effort compensation before returning an error.
    const { error: cleanupError } = await supabase.storage
      .from("photos")
      .remove([path]);
    if (cleanupError) {
      return jsonError(
        "O envio falhou e um arquivo temporário pode precisar de limpeza.",
        500
      );
    }
    if (
      uploadError.message.includes("23514") ||
      uploadError.message.toLowerCase().includes("at most 6")
    ) {
      return jsonError("O limite de seis fotos foi atingido.", 409);
    }
    return jsonError(
      "Não foi possível enviar a imagem. Verifique o consentimento e tente novamente.",
      400
    );
  }

  const { error: metadataError } = await supabase
    .from("profile_photos")
    .insert({
      profile_id: profile.id,
      path,
      is_public: false,
      position: nextPosition,
    });

  if (metadataError) {
    const { error: metadataCleanupError } = await supabase
      .from("profile_photos")
      .delete()
      .eq("profile_id", profile.id)
      .eq("path", path);

    if (metadataCleanupError) {
      return jsonError(
        "O registro da imagem falhou e precisa de verificação antes de tentar novamente.",
        500
      );
    }

    const { error: storageCleanupError } = await supabase.storage
      .from("photos")
      .remove([path]);

    if (storageCleanupError) {
      return jsonError(
        "O registro falhou e um arquivo temporário pode precisar de limpeza.",
        500
      );
    }

    if (
      metadataError.message.includes("23514") ||
      metadataError.message.toLowerCase().includes("at most 6")
    ) {
      return jsonError("O limite de seis fotos foi atingido.", 409);
    }
    if (
      metadataError.code === "23505" &&
      (metadataError.message.includes("profile_photos_profile_position_key") ||
        metadataError.details?.includes("(profile_id, position)"))
    ) {
      return jsonError(
        "Essa posição da galeria acabou de ser ocupada. Atualize a galeria e tente novamente.",
        409
      );
    }
    return jsonError("Não foi possível registrar a imagem enviada.", 400);
  }

  return NextResponse.json(
    {
      success: true,
      message: "Foto adicionada como privada.",
    },
    { status: 201 }
  );
}
