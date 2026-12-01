"use client";

import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 20_000_000;
const MAX_IMAGE_DIMENSION = 12_000;
const MAX_PROFILE_PHOTOS = 6;

async function normalizePhoto(file: File): Promise<Blob> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Use uma imagem JPEG, PNG ou WebP.");
  }
  if (!file.size || file.size > MAX_PHOTO_BYTES) {
    throw new Error("A imagem original deve ter no máximo 2 MB.");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Não foi possível abrir essa imagem. Escolha outro arquivo.");
  }

  try {
    if (
      bitmap.width <= 0 ||
      bitmap.height <= 0 ||
      bitmap.width > MAX_IMAGE_DIMENSION ||
      bitmap.height > MAX_IMAGE_DIMENSION ||
      bitmap.width * bitmap.height > MAX_IMAGE_PIXELS
    ) {
      throw new Error("A resolução dessa imagem é muito grande.");
    }

    const scale = Math.min(1, 1080 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));

    const context = canvas.getContext("2d");
    if (!context) throw new Error("Não foi possível processar a imagem.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.85, 0.75, 0.65, 0.55]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality)
      );
      if (blob && blob.size <= MAX_PHOTO_BYTES) return blob;
    }
    throw new Error("A imagem processada ainda ultrapassa 2 MB.");
  } finally {
    bitmap.close();
  }
}

export function ProfilePhotoUpload({
  photoCount,
  consentActive,
}: {
  photoCount: number;
  consentActive: boolean;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function uploadFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;

    if (!consentActive) {
      setMessage("Autorize o armazenamento e processamento das fotos antes de enviar.");
      return;
    }
    if (photoCount + files.length > MAX_PROFILE_PHOTOS) {
      setMessage("Você pode manter no máximo seis fotos. Remova uma antes de adicionar outra.");
      return;
    }

    setBusy(true);
    setMessage("");
    const supabase = createClient();
    const uploadedPaths: string[] = [];

    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) throw new Error("Sua sessão expirou. Entre novamente.");

      const { data: profile, error: profileError } = await supabase
        .from("people")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (profileError || !profile) throw new Error("Não foi possível localizar seu perfil.");

      const { data: currentPhotos, error: photosError } = await supabase
        .from("profile_photos")
        .select("position")
        .eq("profile_id", profile.id)
        .order("position", { ascending: true });
      if (photosError) throw new Error("Não foi possível verificar sua galeria.");
      if ((currentPhotos?.length ?? 0) + files.length > MAX_PROFILE_PHOTOS) {
        throw new Error("Você pode manter no máximo seis fotos.");
      }

      let nextPosition = Math.max(-1, ...(currentPhotos ?? []).map((photo) => photo.position)) + 1;
      for (const file of files) {
        const normalized = await normalizePhoto(file);
        const path = user.id + "/" + crypto.randomUUID() + ".jpg";
        // Track the intended path before the request so a lost response can
        // still trigger best-effort cleanup of an object stored by Supabase.
        uploadedPaths.push(path);
        const { error: uploadError } = await supabase.storage
          .from("photos")
          .upload(path, normalized, {
            contentType: "image/jpeg",
            cacheControl: "0",
            upsert: false,
          });
        if (uploadError) {
          if (uploadError.message.includes("23514") || uploadError.message.toLowerCase().includes("at most 6")) {
            throw new Error("O limite de seis fotos foi atingido.");
          }
          throw new Error("Não foi possível enviar uma das fotos. Verifique o consentimento e tente novamente.");
        }
        const { error: metadataError } = await supabase
          .from("profile_photos")
          .insert({
            profile_id: profile.id,
            path,
            is_public: false,
            position: nextPosition++,
          });
        if (metadataError) {
          throw new Error(
            metadataError.message.includes("23514")
              ? "O limite de seis fotos foi atingido."
              : "A foto foi enviada, mas não pôde ser registrada. Tente novamente."
          );
        }
      }

      setMessage(files.length === 1 ? "Foto adicionada como privada." : "Fotos adicionadas como privadas.");
      router.refresh();
    } catch (error) {
      if (uploadedPaths.length) {
        const { error: metadataCleanupError } = await supabase
          .from("profile_photos")
          .delete()
          .in("path", uploadedPaths);
        if (metadataCleanupError) {
          setMessage("O envio falhou e não foi possível reverter os registros das fotos. Não tente reenviar até verificar a galeria.");
          setBusy(false);
          return;
        }
        const { error: storageCleanupError } = await supabase.storage
          .from("photos")
          .remove(uploadedPaths);
        if (storageCleanupError) {
          setMessage("O envio falhou e um arquivo temporário pode precisar de limpeza. Não tente reenviar até verificar a galeria.");
          setBusy(false);
          return;
        }
      }
      setMessage(error instanceof Error ? error.message : "Não foi possível enviar as fotos.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="profile-photo-upload">
      <label className={`profile-photo-upload-button ${busy || !consentActive || photoCount >= MAX_PROFILE_PHOTOS ? "disabled" : ""}`}>
        {busy ? "Enviando…" : "Adicionar fotos"}
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          disabled={busy || !consentActive || photoCount >= MAX_PROFILE_PHOTOS}
          onChange={uploadFiles}
          aria-label="Selecionar fotos para adicionar ao perfil"
        />
      </label>
      <small>JPEG, PNG ou WebP · até 2 MB por imagem · máximo de seis fotos</small>
      {message && <p role="status" className="profile-photo-upload-message">{message}</p>}
    </div>
  );
}
