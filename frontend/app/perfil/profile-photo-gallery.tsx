"use client";

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { ProfilePhotoLightbox } from "./profile-photo-lightbox";
import { grantPhotoConsent } from "./actions";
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
  const effectivePhotos = photos.map((photo) => {
    const setting = photoSettings.find((item) => item.id === photo.id);
    return setting ? { ...photo, isPublic: setting.isPublic, position: setting.position } : photo;
  }).sort((a, b) => a.position - b.position);

  useEffect(() => () => {
    Object.values(previewUrls.current).forEach((url) => URL.revokeObjectURL(url));
  }, []);

  function changePhotoVisibility(photoId: number, nextValue: boolean) {
    if (busy || isSaving) return;
    setPhotoVisibility(photoId, nextValue);
    setMessage("Photo privacy changed. Click “Save changes” to confirm.");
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
      setMessage("Each original image must be no larger than 2 MB.");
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
        throw new Error(result.error ?? "Could not delete the photo. Please try again.");
      }
      setMessage("Photo deleted.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not delete the photo.");
    } finally {
      setBusy(false);
    }
  }

  async function acceptPhotoConsent() {
    if (busy || !ownershipConfirmed || !processingConsent) {
      setMessage("Check both statements to accept the terms.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await grantPhotoConsent(ownershipConfirmed, processingConsent);
      if (!result.ok) throw new Error("Could not record consent. Please try again.");
      setOwnershipConfirmed(false);
      setProcessingConsent(false);
      setMessage("Consent recorded. You can now upload your photos whenever you like.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not record consent.");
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
      setMessage("You can keep up to six photos.");
      return;
    }
    if (!consentActive) {
      setMessage("Accept the consent terms before uploading photos.");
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
          const detail = result.error ?? "Could not upload one of the photos.";
          throw new Error(uploaded > 0 ? uploaded + " photo(s) added. " + detail : detail);
        }
        uploaded += 1;
      }

      Object.values(previewUrls.current).forEach((url) => URL.revokeObjectURL(url));
      previewUrls.current = {};
      setStaged({});
      setOwnershipConfirmed(false);
      setProcessingConsent(false);
      setMessage(uploaded === 1 ? "Photo uploaded as private." : "Photos uploaded as private.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not upload the photos.");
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
      <div className="profile-photo-grid" aria-label="Grid for up to six photos">
        {slots.map((photo, index) => {
          const file = staged[index];
          const preview = file ? previewUrls.current[index] : null;
          return (
            <div
              className={`profile-photo-slot ${index === 0 ? "primary-photo-slot" : "secondary-photo-slot"} ${photo?.url || preview ? "has-photo" : ""} ${file ? "photo-staged" : ""}`}
              key={photo?.id ?? `empty-${index}`}
              style={!photo && preview ? { backgroundImage: `linear-gradient(180deg, rgba(12,10,16,.08), rgba(12,10,16,.42)), url("${preview}")` } : undefined}
              role="group"
              aria-label={photo ? `Profile photo ${index + 1}` : `Photo slot ${index + 1}`}
            >
              {photo?.url && (
                <>
                  <img className="profile-photo-image" src={photo.url} alt="" aria-hidden="true" decoding="async" />
                  <span className="profile-photo-image-overlay" aria-hidden="true" />
                </>
              )}
              {index === 0 && <span className="primary-photo-label">MAIN PHOTO</span>}
              {!photo && !file && (
                <button type="button" className="photo-slot-add" onClick={() => chooseSlot(index)} disabled={busy || isSaving || photos.length + Object.keys(staged).length >= MAX_PROFILE_PHOTOS}>
                  <span className="photo-slot-plus">＋</span>
                  <small>Add photo</small>
                </button>
              )}
              {file && (
                <div className="photo-staged-controls">
                  <small>Ready to upload</small>
                  <button type="button" onClick={() => removeStaged(index)} disabled={busy}>Remove selection</button>
                </div>
              )}
              {photo && <ProfilePhotoLightbox photos={effectivePhotos} initialPhotoId={photo.id} />}
              {photo && (
                <div className="profile-photo-controls">
                  <small>{photo.url ? (photo.isPublic ? "Public" : "Private") : "Photo unavailable"}</small>
                  <button type="button" disabled={busy || isSaving || !photo.url || (!photo.isPublic && !consentActive)} onClick={() => changePhotoVisibility(photo.id, !photo.isPublic)}>{photo.isPublic ? "Make private" : "Make public"}</button>
                  {index > 0 && <button type="button" className="profile-photo-primary" disabled={isSaving} onClick={() => setPrimaryPhoto(photo.id)}>Set as primary</button>}
                  <button type="button" className="profile-photo-delete" disabled={busy || isSaving} onClick={() => void deletePhoto(photo.id)}>Delete photo</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <input ref={inputRef} className="profile-photo-hidden-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={onFileChange} aria-label="Select a photo for the chosen slot" />
      <div className="profile-photo-upload">
        {!consentActive && (
          <div className="profile-photo-consent-form" aria-live="polite">
            <p>Before uploading photos, confirm both statements:</p>
            <label className="profile-consent-checkbox"><input type="checkbox" checked={ownershipConfirmed} onChange={(event) => setOwnershipConfirmed(event.target.checked)} disabled={busy} /> I confirm that the photos I upload belong to me and show only me.</label>
            <label className="profile-consent-checkbox"><input type="checkbox" checked={processingConsent} onChange={(event) => setProcessingConsent(event.target.checked)} disabled={busy} /> I authorize Incluna to store and process the photos I upload to operate the platform features.</label>
            <button type="button" className="profile-photo-submit" onClick={acceptPhotoConsent} disabled={busy || !ownershipConfirmed || !processingConsent}>
              {busy ? "Recording…" : "Accept terms"}
            </button>
          </div>
        )}
        <button type="button" className="profile-photo-submit" onClick={submitPhotos} disabled={busy || !Object.keys(staged).length || !consentActive}>
          {busy ? "Uploading photos…" : "Upload photos"}
        </button>
        <small>JPEG, PNG ou WebP · up to 2 MB per image · maximum of six photos</small>
        {message && <p role="status" className="profile-photo-upload-message">{message}</p>}
      </div>
    </>
  );
}
