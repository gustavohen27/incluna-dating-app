"use client";

/* eslint-disable @next/next/no-img-element -- Images are served directly from Supabase; keep delivery independent of Next.js image optimization. */

import { useEffect, useState } from "react";

type Photo = { id: number; url: string | null; isPublic: boolean; position?: number };

export function ProfilePhotoLightbox({
  photos,
  initialPhotoId,
}: {
  photos: Photo[];
  initialPhotoId: number;
}) {
  const [open, setOpen] = useState(false);
  const availablePhotos = photos.filter((photo) => photo.url);
  const initialIndex = Math.max(0, availablePhotos.findIndex((photo) => photo.id === initialPhotoId));
  const [activeIndex, setActiveIndex] = useState(initialIndex);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
      if (event.key === "ArrowRight") setActiveIndex((index) => (index + 1) % availablePhotos.length);
      if (event.key === "ArrowLeft") setActiveIndex((index) => (index - 1 + availablePhotos.length) % availablePhotos.length);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, availablePhotos.length]);

  if (!availablePhotos.length) return null;
  const activePhoto = availablePhotos[activeIndex] ?? availablePhotos[0];

  return (
    <>
      <button
        type="button"
        className="profile-photo-fullscreen-trigger"
        onClick={() => { setActiveIndex(initialIndex); setOpen(true); }}
        aria-label={`Visualizar foto ${initialIndex + 1} em tela cheia`}
        title="Visualizar em tela cheia"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M8 3H3v5 M3 3l6 6 M16 3h5v5 M21 3l-6 6 M8 21H3v-5 M3 21l6-6 M16 21h5v-5 M21 21l-6-6" />
        </svg>
      </button>
      {open && (
        <div className="photo-lightbox" role="dialog" aria-modal="true" aria-label="Visualização das fotos do perfil">
          <button type="button" className="photo-lightbox-close" onClick={() => setOpen(false)} aria-label="Fechar visualização">×</button>
          {availablePhotos.length > 1 && <button type="button" className="photo-lightbox-arrow previous" onClick={() => setActiveIndex((index) => (index - 1 + availablePhotos.length) % availablePhotos.length)} aria-label="Foto anterior">‹</button>}
          <img src={activePhoto.url ?? ""} alt={`Foto ${activeIndex + 1} do perfil`} />
          {availablePhotos.length > 1 && <button type="button" className="photo-lightbox-arrow next" onClick={() => setActiveIndex((index) => (index + 1) % availablePhotos.length)} aria-label="Próxima foto">›</button>}
          <span className="photo-lightbox-count">{activeIndex + 1} / {availablePhotos.length}</span>
        </div>
      )}
    </>
  );
}
