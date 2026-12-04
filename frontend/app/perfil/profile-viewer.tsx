"use client";

/* eslint-disable @next/next/no-img-element -- Images are served directly from Supabase; keep delivery independent of Next.js image optimization. */

import Link from "next/link";
import { useState } from "react";
import { PROFILE_GROUPS, type ProfileFieldDefinition } from "@/lib/profile-fields";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";

type ProfilePhoto = { src: string; label: string };
type ProfileViewerProps = {
  name: string;
  age?: string | number | null;
  city?: string | null;
  distanceKm?: number | null;
  fields: Array<{ field: ProfileFieldDefinition; value: string | number; visibility?: "public" | "private" }>;
  photos: ProfilePhoto[];
  ownProfile: boolean;
  profileId?: number;
  ownProfileId?: number;
};

export function ProfileViewer({ name, age, city, distanceKm, fields, photos, ownProfile, profileId, ownProfileId }: ProfileViewerProps) {
  const [activePhoto, setActivePhoto] = useState(0);
  const grouped = PROFILE_GROUPS.map((group) => {
    const all = "subgroups" in group ? group.subgroups.flatMap((item) => item.fields) : group.fields;
    return { title: group.title, fields: all.flatMap((field) => {
      const found = fields.find((entry) => entry.field.id === field.id);
      return found ? [found] : [];
    }) };
  }).filter((group) => group.fields.length > 0);

  return (
    <main className="profile-view-page">
      <header className="profile-view-top">
        <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /><span>Incluna</span></Link>
        <div className="profile-view-top-actions">
          {ownProfile && <Link className="profile-preview-link" href="/perfil">Editar perfil</Link>}
          <Link className="profile-back" href={ownProfile ? "/perfil" : "/"} aria-label="Voltar">←</Link>
        </div>
      </header>
      <section className="profile-view-card">
        <div className="profile-view-heading">
          <span className="eyebrow">{ownProfile ? "VISUALIZAÇÃO DO SEU PERFIL" : "PERFIL"}</span>
          <h1>{name}{age !== null && age !== undefined && age !== "" ? ", " + age : ""}</h1>
          {!ownProfile && profileId !== undefined && ownProfileId !== undefined && <ProfileActionMenu targetProfileId={profileId} ownProfileId={ownProfileId} context="profile" />}
          {(city || distanceKm !== null && distanceKm !== undefined) && <p>{[city, distanceKm !== null && distanceKm !== undefined ? distanceKm + " km de você" : null].filter(Boolean).join(" · ")}</p>}
          {ownProfile && <p className="profile-view-note">Esta visualização inclui também informações privadas, identificadas individualmente.</p>}
        </div>
        {photos.length > 0 ? (
          <div className="profile-view-presentation">
            <div className="profile-view-photo-stage">
              <button className="profile-view-photo-arrow previous" type="button" aria-label="Foto anterior" onClick={() => setActivePhoto((current) => (current - 1 + photos.length) % photos.length)} disabled={photos.length < 2}>‹</button>
              <img className="profile-view-active-photo" src={photos[activePhoto % photos.length].src} alt={photos[activePhoto % photos.length].label} />
              <button className="profile-view-photo-arrow next" type="button" aria-label="Próxima foto" onClick={() => setActivePhoto((current) => (current + 1) % photos.length)} disabled={photos.length < 2}>›</button>
              <span className="profile-view-photo-counter">{(activePhoto % photos.length) + 1} / {photos.length}</span>
            </div>
            <div className="profile-view-thumbnails" aria-label="Selecionar foto">
              {Array.from({ length: 5 }, (_, index) => {
                const photo = photos[index];
                return <button key={index} type="button" className={"profile-view-thumbnail " + (photo ? "" : "is-empty") + (index === activePhoto ? " selected" : "")} onClick={() => photo && setActivePhoto(index)} disabled={!photo} aria-label={photo ? "Exibir foto " + (index + 1) : "Foto " + (index + 1) + " indisponível"} aria-pressed={index === activePhoto}>{photo ? <img src={photo.src} alt="" /> : <span />}</button>;
              })}
            </div>
          </div>
        ) : <p className="profile-view-empty">Nenhuma foto disponível para visualização.</p>}
        <div className="profile-view-groups">
          {grouped.map((group) => <details className="profile-view-group" key={group.title} open={false}>
            <summary><h2>{group.title}</h2><span>{group.fields.length} {group.fields.length === 1 ? "tipo" : "tipos"}</span><i aria-hidden="true" /></summary>
            <div className="profile-view-fields">
              {group.fields.map(({ field, value, visibility }) => <article className="profile-view-field" key={field.id}>
                <div><span>{field.label}</span><strong>{field.optionLabels?.[String(value)] ?? String(value)}</strong></div>
                {ownProfile && <small className={visibility === "public" ? "is-public" : "is-private"}>{visibility === "public" ? "Público" : "Privado"}</small>}
              </article>)}
            </div>
          </details>)}
        </div>
      </section>
    </main>
  );
}
