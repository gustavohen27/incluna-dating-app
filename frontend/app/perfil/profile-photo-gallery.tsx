"use client";

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { ProfilePhotoLightbox } from "./profile-photo-lightbox";
import { grantPhotoConsent, savePhotoVisibility } from "./actions";
import { useProfileChanges } from "./profile-changes";

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_PROFILE_PHOTOS = 6;

type Photo = { id: number; url: string | null; isPublic: boolean; position: number };

export function ProfilePhotoGallery({
  photos,
  consentActive,
}: {
  photos: Photo[];
  consentActive: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const previewUrls = useRef<Record<number, string>>({});
  const [staged, setStaged] = useState<Record<number, File>>({});
  const [ownershipConfirmed, setOwnershipConfirmed] = useState(false);
  const [processingConsent, setProcessingConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  const { photoSettings, setPhotoVisibility, setPrimaryPhoto, isSaving } = useProfileChanges();
  const [visibilityBusyId, setVisibilityBusyId] = useState<number | null>(null);
  const effectivePhotos = photos.map((photo) => {
    const setting = photoSettings.find((item) => item.id === photo.id);
    return setting ? { ...photo, isPublic: setting.isPublic, position: setting.position } : photo;
  }).sort((a, b) => a.position - b.position);

  useEffect(() => () => {
    Object.values(previewUrls.current).forEach((url) => URL.revokeObjectURL(url));
  }, []);

  async function changePhotoVisibility(photoId: number, nextValue: boolean) {
    if (visibilityBusyId !== null || busy || isSaving) return;
    setVisibilityBusyId(photoId);
    setMessage("");
    try {
      const result = await savePhotoVisibility(photoId, nextValue);
      if (!result.ok) throw new Error("Não foi possível alterar a privacidade da foto. Verifique o consentimento e tente novamente.");
      setPhotoVisibility(photoId, nextValue);
      setMessage("Privacidade da foto atualizada.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível alterar a privacidade da foto.");
    } finally {
      setVisibilityBusyId(null);
    }
  }

  function chooseSlot(index: number) {
    setActiveSlot(index);
    inputRef.current?.click();
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || activeSlot === null) return;
    if (file.size <= 0 || file.size > MAX_PHOTO_BYTES) {
      setMessage("Cada imagem original deve ter no máximo 2 MB.");
      return;
    }
    const previousUrl = previewUrls.current[activeSlot];
    if (previousUrl) URL.revokeObjectURL(previousUrl);
    previewUrls.current[activeSlot] = URL.createObjectURL(file);
    setStaged((current) => ({ ...current, [activeSlot]: file }));
    setMessage("");
    setActiveSlot(null);
  }

  function removeStaged(index: number) {
    const previewUrl = previewUrls.current[index];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    delete previewUrls.current[index];
    setStaged((current) => {
      const next = { ...current };
      delete next[index];
      return next;
    });
  }

  async function deletePhoto(photoId: number) {
    if (busy || isSaving) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/profile-photos/" + encodeURIComponent(String(photoId)), {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!response.ok) {
        const result = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(result.error ?? "Não foi possível excluir a foto. Tente novamente.");
      }
      setMessage("Foto excluída.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível excluir a foto.");
    } finally {
      setBusy(false);
    }
  }

  async function acceptPhotoConsent() {
    if (busy || !ownershipConfirmed || !processingConsent) {
      setMessage("Marque as duas declarações para aceitar os termos.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await grantPhotoConsent(ownershipConfirmed, processingConsent);
      if (!result.ok) throw new Error("Não foi possível registrar o consentimento. Tente novamente.");
      setOwnershipConfirmed(false);
      setProcessingConsent(false);
      setMessage("Consentimento registrado. Agora você pode enviar suas fotos quando quiser.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível registrar o consentimento.");
    } finally {
      setBusy(false);
    }
  }

  async function submitPhotos() {
    const selected = Object.entries(staged)
      .map(([slot, file]) => ({ slot: Number(slot), file }))
      .sort((a, b) => a.slot - b.slot);
    if (!selected.length || busy) return;
    if (photos.length + selected.length > MAX_PROFILE_PHOTOS) {
      setMessage("Você pode manter no máximo seis fotos.");
      return;
    }
    if (!consentActive) {
      setMessage("Aceite os termos de consentimento antes de enviar fotos.");
      return;
    }

    setBusy(true);
    setMessage("");
    let uploaded = 0;
    try {
      for (const item of selected) {
        const body = new FormData();
        body.append("file", item.file);
        body.append("position", String(item.slot));
        const response = await fetch("/api/profile-photos", {
          method: "POST",
          body,
          credentials: "same-origin",
        });
        const result = (await response.json().catch(() => ({}))) as { error?: string };
        if (!response.ok) {
          const detail = result.error ?? "Não foi possível enviar uma das fotos.";
          throw new Error(uploaded > 0 ? uploaded + " foto(s) adicionada(s). " + detail : detail);
        }
        uploaded += 1;
      }

      Object.values(previewUrls.current).forEach((url) => URL.revokeObjectURL(url));
      previewUrls.current = {};
      setStaged({});
      setOwnershipConfirmed(false);
      setProcessingConsent(false);
      setMessage(uploaded === 1 ? "Foto enviada como privada." : "Fotos enviadas como privadas.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível enviar as fotos.");
      if (uploaded > 0) {
        setStaged((current) => {
          const next = { ...current };
          selected.slice(0, uploaded).forEach(({ slot }) => delete next[slot]);
          return next;
        });
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  const slots = Array.from({ length: MAX_PROFILE_PHOTOS }, (_, index) => effectivePhotos.find((photo) => photo.position === index) ?? null);
  return (
    <>
      <div className="profile-photo-grid" aria-label="Grade para até seis fotos">
        {slots.map((photo, index) => {
          const file = staged[index];
          const preview = file ? previewUrls.current[index] : null;
          return (
            <div
              className={`profile-photo-slot ${index === 0 ? "primary-photo-slot" : "secondary-photo-slot"} ${photo?.url || preview ? "has-photo" : ""} ${file ? "photo-staged" : ""}`}
              key={photo?.id ?? `empty-${index}`}
              style={photo?.url ? { backgroundImage: `linear-gradient(180deg, rgba(12,10,16,.08), rgba(12,10,16,.58)), url("${photo.url}")` } : preview ? { backgroundImage: `linear-gradient(180deg, rgba(12,10,16,.08), rgba(12,10,16,.42)), url("${preview}")` } : undefined}
              role="group"
              aria-label={photo ? `Foto ${index + 1} do perfil` : `Espaço para foto ${index + 1}`}
            >
              {index === 0 && <span className="primary-photo-label">FOTO PRINCIPAL</span>}
              {!photo && !file && (
                <button type="button" className="photo-slot-add" onClick={() => chooseSlot(index)} disabled={busy || isSaving || photos.length + Object.keys(staged).length >= MAX_PROFILE_PHOTOS}>
                  <span className="photo-slot-plus">＋</span>
                  <small>Adicionar foto</small>
                </button>
              )}
              {file && (
                <div className="photo-staged-controls">
                  <small>Pronta para envio</small>
                  <button type="button" onClick={() => removeStaged(index)} disabled={busy}>Remover seleção</button>
                </div>
              )}
              {photo && <ProfilePhotoLightbox photos={effectivePhotos} initialPhotoId={photo.id} />}
              {photo && (
                <div className="profile-photo-controls">
                  <small>{photo.url ? (photo.isPublic ? "Pública" : "Privada") : "Foto indisponível"}</small>
                  <button type="button" disabled={isSaving || visibilityBusyId !== null || !photo.url || (!photo.isPublic && !consentActive)} onClick={() => void changePhotoVisibility(photo.id, !photo.isPublic)}>{visibilityBusyId === photo.id ? "Salvando…" : photo.isPublic ? "Tornar privada" : "Tornar pública"}</button>
                  {index > 0 && <button type="button" className="profile-photo-primary" disabled={isSaving} onClick={() => setPrimaryPhoto(photo.id)}>Definir como principal</button>}
                  <button type="button" className="profile-photo-delete" disabled={busy || isSaving} onClick={() => void deletePhoto(photo.id)}>Excluir foto</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <input ref={inputRef} className="profile-photo-hidden-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={onFileChange} aria-label="Selecionar foto para o espaço escolhido" />
      <div className="profile-photo-upload">
        {!consentActive && (
          <div className="profile-photo-consent-form" aria-live="polite">
            <p>Antes de enviar fotos, confirme as duas declarações:</p>
            <label><input type="checkbox" checked={ownershipConfirmed} onChange={(event) => setOwnershipConfirmed(event.target.checked)} disabled={busy} /> Declaro que as fotos enviadas são minhas e mostram apenas a mim.</label>
            <label><input type="checkbox" checked={processingConsent} onChange={(event) => setProcessingConsent(event.target.checked)} disabled={busy} /> Autorizo o Incluna a armazenar e processar as fotos que eu enviar para operar as funcionalidades da plataforma.</label>
            <button type="button" className="profile-photo-submit" onClick={acceptPhotoConsent} disabled={busy || !ownershipConfirmed || !processingConsent}>
              {busy ? "Registrando…" : "Aceitar termos"}
            </button>
          </div>
        )}
        <button type="button" className="profile-photo-submit" onClick={submitPhotos} disabled={busy || !Object.keys(staged).length || !consentActive}>
          {busy ? "Enviando fotos…" : "Enviar fotos"}
        </button>
        <small>JPEG, PNG ou WebP · até 2 MB por imagem · máximo de seis fotos</small>
        {message && <p role="status" className="profile-photo-upload-message">{message}</p>}
      </div>
    </>
  );
}
