"use client";
import { useEffect, useState } from "react";
type Photo = { id: number; url: string | null; isPublic: boolean };
export function ProfilePhotoLightbox({ photos }: { photos: Photo[] }) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const availablePhotos = photos.filter((photo) => photo.url);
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
  const activePhoto = availablePhotos[activeIndex];
  return <>
    <button type="button" className="profile-photo-view-button" onClick={() => { setActiveIndex(0); setOpen(true); }}>Visualizar fotos em tela cheia</button>
    {open && <div className="photo-lightbox" role="dialog" aria-modal="true" aria-label="Visualização das fotos do perfil">
      <button type="button" className="photo-lightbox-close" onClick={() => setOpen(false)} aria-label="Fechar visualização">×</button>
      {availablePhotos.length > 1 && <button type="button" className="photo-lightbox-arrow previous" onClick={() => setActiveIndex((index) => (index - 1 + availablePhotos.length) % availablePhotos.length)} aria-label="Foto anterior">‹</button>}
      <img src={activePhoto.url ?? ""} alt={`Foto ${activeIndex + 1} do perfil`} />
      {availablePhotos.length > 1 && <button type="button" className="photo-lightbox-arrow next" onClick={() => setActiveIndex((index) => (index + 1) % availablePhotos.length)} aria-label="Próxima foto">›</button>}
      <span className="photo-lightbox-count">{activeIndex + 1} / {availablePhotos.length}</span>
    </div>}
  </>;
}