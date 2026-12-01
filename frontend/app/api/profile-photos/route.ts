import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  MAX_PHOTO_BYTES,
  MAX_PROFILE_PHOTOS,
  normalizeProfileImage,
  PhotoImageValidationError,
} from "@/lib/profile-image";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_REQUEST_BYTES = 13 * 1024 * 1024;

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).origin !== request.nextUrl.origin) {
    return jsonError("Origem da requisição não autorizada.", 403);
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_REQUEST_BYTES) {
    return jsonError("O envio ultrapassa o limite permitido.", 413);
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return jsonError("Sua sessão expirou. Entre novamente.", 401);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonError("Não foi possível ler os arquivos enviados.", 400);
  }

  const entries = formData.getAll("files");
  if (
    entries.length < 1 ||
    entries.length > MAX_PROFILE_PHOTOS ||
    entries.some((entry) => typeof entry === "string" || !("arrayBuffer" in entry))
  ) {
    return jsonError("Envie de uma a seis imagens.", 400);
  }

  const files = entries as File[];
  if (files.some((file) => file.size <= 0 || file.size > MAX_PHOTO_BYTES)) {
    return jsonError("Cada imagem original deve ter no máximo 2 MB.", 413);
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
  if ((currentPhotos?.length ?? 0) + files.length > MAX_PROFILE_PHOTOS) {
    return jsonError("Você pode manter no máximo seis fotos.", 409);
  }

  let normalized: Buffer[];
  try {
    normalized = await Promise.all(
      files.map(async (file) => normalizeProfileImage(Buffer.from(await file.arrayBuffer())))
    );
  } catch (error) {
    if (error instanceof PhotoImageValidationError) {
      return jsonError(error.message, 422);
    }
    return jsonError("Não foi possível processar uma das imagens.", 422);
  }

  const nextPosition =
    Math.max(-1, ...(currentPhotos ?? []).map((photo) => photo.position)) + 1;
  const paths = normalized.map(
    () => user.id + "/" + crypto.randomUUID() + ".jpg"
  );
  const attemptedPaths: string[] = [];

  for (let index = 0; index < normalized.length; index += 1) {
    const path = paths[index];
    attemptedPaths.push(path);
    const { error: uploadError } = await supabase.storage
      .from("photos")
      .upload(path, normalized[index], {
        contentType: "image/jpeg",
        cacheControl: "0",
        upsert: false,
      });

    if (uploadError) {
      const { error: cleanupError } = await supabase.storage
        .from("photos")
        .remove(attemptedPaths);
      if (cleanupError) {
        return jsonError(
          "O envio falhou e um arquivo temporário pode precisar de limpeza. Entre em contato com o suporte.",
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
        "Não foi possível enviar as imagens. Verifique o consentimento e tente novamente.",
        400
      );
    }
  }

  const rows = paths.map((path, index) => ({
    profile_id: profile.id,
    path,
    is_public: false,
    position: nextPosition + index,
  }));

  const { error: metadataError } = await supabase
    .from("profile_photos")
    .insert(rows);

  if (metadataError) {
    const { error: metadataCleanupError } = await supabase
      .from("profile_photos")
      .delete()
      .in("path", paths);

    if (metadataCleanupError) {
      return jsonError(
        "O registro das fotos falhou e precisa de verificação antes de tentar novamente.",
        500
      );
    }

    const { error: storageCleanupError } = await supabase.storage
      .from("photos")
      .remove(paths);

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
    return jsonError("Não foi possível registrar as imagens enviadas.", 400);
  }

  return NextResponse.json(
    {
      success: true,
      count: paths.length,
      message: paths.length === 1
        ? "Foto adicionada como privada."
        : "Fotos adicionadas como privadas.",
    },
    { status: 201 }
  );
}
