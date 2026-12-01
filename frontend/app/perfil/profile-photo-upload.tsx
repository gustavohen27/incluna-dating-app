"use client";

import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useRouter } from "next/navigation";

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_PROFILE_PHOTOS = 6;

export function ProfilePhotoUpload({
  photoCount,
  consentActive,
}: {
  photoCount: number;
  consentActive: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();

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
    if (files.some((file) => file.size <= 0 || file.size > MAX_PHOTO_BYTES)) {
      setMessage("Cada imagem original deve ter no máximo 2 MB.");
      return;
    }

    setBusy(true);
    setMessage("");
    let uploaded = 0;

    try {
      for (const file of files) {
        const body = new FormData();
        body.append("file", file);

        const response = await fetch("/api/profile-photos", {
          method: "POST",
          body,
          credentials: "same-origin",
        });
        const result = (await response.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
        };

        if (!response.ok) {
          const detail = result.error ?? "Não foi possível enviar uma das fotos.";
          throw new Error(uploaded > 0 ? uploaded + " foto(s) adicionada(s). " + detail : detail);
        }
        uploaded += 1;
      }

      setMessage(uploaded === 1 ? "Foto adicionada como privada." : "Fotos adicionadas como privadas.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível enviar as fotos.");
      if (uploaded > 0) router.refresh();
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
