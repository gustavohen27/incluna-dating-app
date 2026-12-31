"use client";

/* eslint-disable @next/next/no-img-element -- Images are served directly from Supabase; keep delivery independent of Next.js image optimization. */

import Link from "next/link";
import { useState } from "react";
import { PROFILE_GROUPS, type ProfileFieldDefinition } from "@/lib/profile-fields";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";
import { createClient } from "@/lib/supabase/client";

type ProfilePhoto = { src: string; label: string };
type ProfileViewerProps = {
  name: string;
  age?: string | number | null;
  distanceKm?: number | null;
  fields: Array<{ field: ProfileFieldDefinition; value: string | number; visibility?: "public" | "private" }>;
  photos: ProfilePhoto[];
  ownProfile: boolean;
  profileId?: number;
  ownProfileId?: number;
  bio?: string | null;
  verified?: boolean;
};

export function ProfileViewer({ name, age, distanceKm, fields, photos, ownProfile, profileId, ownProfileId, bio, verified = false }: ProfileViewerProps) {
  const [activePhoto, setActivePhoto] = useState(0);
  const [likeBusy, setLikeBusy] = useState(false);
  const [likeSent, setLikeSent] = useState(false);
  const [likeMessage, setLikeMessage] = useState("");

  async function sendLike() {
    if (ownProfile || profileId === undefined || ownProfileId === undefined || likeBusy || likeSent) return;
    setLikeBusy(true);
    setLikeMessage("");
    try {
      const supabase = createClient();
      const { error } = await supabase.from("likes").insert({ from_id: ownProfileId, to_id: profileId });
      if (error && error.code !== "23505") throw error;
      setLikeSent(true);
      setLikeMessage(error?.code === "23505" ? "You already liked this profile." : "Like sent.");
      window.dispatchEvent(new Event("incluna:interactions-changed"));
    } catch (error) {
      console.error("Could not like profile", error);
      setLikeMessage("Could not send the like. Please try again.");
    } finally {
      setLikeBusy(false);
    }
  }
  async function sendSuperLike() {
    if (ownProfile || profileId === undefined || likeBusy) return;
    setLikeBusy(true);
    setLikeMessage("");
    try {
      const supabase = createClient();
      const { data: remaining, error } = await supabase.rpc("send_super_like", { p_target_profile_id: profileId });
      if (error) throw error;
      setLikeMessage("Super Like sent. " + Number(remaining) + " remaining.");
      window.dispatchEvent(new Event("incluna:interactions-changed"));
    } catch (error) {
      setLikeMessage(error instanceof Error && error.message.includes("No Super Likes available")
        ? "You have no Super Likes remaining. Purchase options will be available soon."
        : "Could not send your Super Like. Please try again.");
    } finally {
      setLikeBusy(false);
    }
  }

  async function passProfile() {
    if (ownProfile || profileId === undefined || likeBusy) return;
    setLikeBusy(true);
    setLikeMessage("");
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("pass_profile", { p_target_profile_id: profileId });
      if (error) throw error;
      window.location.assign("/");
    } catch {
      setLikeMessage("Could not pass on this profile. Please try again.");
      setLikeBusy(false);
    }
  }

  function sendDirectMessage() {
    if (profileId !== undefined) window.location.assign("/chat?requestProfileId=" + encodeURIComponent(String(profileId)));
  }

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
          {ownProfile && <Link className="profile-preview-link" href="/perfil">Edit profile</Link>}
          <Link className="profile-back" href={ownProfile ? "/perfil" : "/"} aria-label="Back">←</Link>
        </div>
      </header>
      <section className="profile-view-card">
        <div className="profile-view-heading">
          <span className="eyebrow">{ownProfile ? "YOUR PROFILE PREVIEW" : "PROFILE"}</span>
          <h1>{name}{verified && <span className="profile-verified-badge" title="Email verified">✓ Verified</span>}{age !== null && age !== undefined && age !== "" ? ", " + age : ""}</h1>
          {!ownProfile && profileId !== undefined && ownProfileId !== undefined && <ProfileActionMenu targetProfileId={profileId} ownProfileId={ownProfileId} context="profile" />}
          {!ownProfile && distanceKm !== null && distanceKm !== undefined && <p>{distanceKm} km away</p>}
          {ownProfile && <p className="profile-view-note">This preview also includes private information, clearly identified individually.</p>}
        </div>
        {photos.length > 0 ? (
          <div className="profile-view-presentation">
            <div className="profile-view-photo-stage">
              <button className="profile-view-photo-arrow previous" type="button" aria-label="Previous photo" onClick={() => setActivePhoto((current) => (current - 1 + photos.length) % photos.length)} disabled={photos.length < 2}>‹</button>
              <img className="profile-view-active-photo" src={photos[activePhoto % photos.length].src} alt={photos[activePhoto % photos.length].label} />
              <button className="profile-view-photo-arrow next" type="button" aria-label="Next photo" onClick={() => setActivePhoto((current) => (current + 1) % photos.length)} disabled={photos.length < 2}>›</button>
              <span className="profile-view-photo-counter">{(activePhoto % photos.length) + 1} / {photos.length}</span>
            </div>
            <div className="profile-view-thumbnails" aria-label="Select photo">
              {Array.from({ length: 5 }, (_, index) => {
                const photo = photos[index];
                return <button key={index} type="button" className={"profile-view-thumbnail " + (photo ? "" : "is-empty") + (index === activePhoto ? " selected" : "")} onClick={() => photo && setActivePhoto(index)} disabled={!photo} aria-label={photo ? "View photo " + (index + 1) : "Photo " + (index + 1) + " unavailable"} aria-pressed={index === activePhoto}>{photo ? <img src={photo.src} alt="" /> : <span />}</button>;
              })}
            </div>
          </div>
        ) : <p className="profile-view-empty">No photos available to display.</p>}
        {bio && bio.trim() && <section className="profile-view-bio" aria-labelledby="profile-view-bio-title"><span className="eyebrow">ABOUT</span><h2 id="profile-view-bio-title">Bio</h2><p>{bio}</p></section>}
        <div className="profile-view-groups">
          {grouped.map((group) => <details className="profile-view-group" key={group.title} open={false}>
            <summary><h2>{group.title}</h2><span>{group.fields.length} {group.fields.length === 1 ? "type" : "types"}</span><i aria-hidden="true" /></summary>
            <div className="profile-view-fields">
              {group.fields.map(({ field, value, visibility }) => <article className="profile-view-field" key={field.id}>
                <div><span>{field.label}</span><strong>{field.optionLabels?.[String(value)] ?? String(value)}</strong></div>
                {ownProfile && <small className={visibility === "public" ? "is-public" : "is-private"}>{visibility === "public" ? "Public" : "Private"}</small>}
              </article>)}
            </div>
          </details>)}
        </div>
        {!ownProfile && profileId !== undefined && ownProfileId !== undefined && (
          <div className="profile-view-like-area">
            {likeMessage && <p role="status" aria-live="polite">{likeMessage}</p>}
            <div className="profile-card-actions" aria-label="Profile actions">
              <button className="profile-action-circle profile-action-pass" type="button" onClick={() => void passProfile()} disabled={likeBusy} aria-label="Pass on this profile" title="Pass">
                <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="profile-action-x-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="m7 7 10 10M17 7 7 17" fill="none" stroke="url(#profile-action-x-gradient)" strokeWidth="2" strokeLinecap="round"/></svg>
              </button>
              <button className="profile-action-circle profile-action-super-like" type="button" onClick={() => void sendSuperLike()} disabled={likeBusy} aria-label="Send a Super Like" title="Super Like">
                <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="profile-action-star-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="m12 3 2.75 5.57 6.15.9-4.45 4.34 1.05 6.13L12 17.05l-5.5 2.89 1.05-6.13L3.1 9.47l6.15-.9L12 3Z" fill="none" stroke="url(#profile-action-star-gradient)" strokeWidth="1.8" strokeLinejoin="round"/></svg>
              </button>
              <button className="profile-action-circle profile-action-like" type="button" onClick={() => void sendLike()} disabled={likeBusy || likeSent} aria-label="Like this profile" title="Like">
                <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="profile-action-heart-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="M20.8 8.8c0 5-8.8 11-8.8 11s-8.8-6-8.8-11A4.8 4.8 0 0 1 12 6a4.8 4.8 0 0 1 8.8 2.8Z" fill="none" stroke="url(#profile-action-heart-gradient)" strokeWidth="1.8" strokeLinejoin="round"/></svg>
              </button>
              <button className="profile-action-circle profile-action-message" type="button" onClick={sendDirectMessage} disabled={likeBusy} aria-label="Send a direct message" title="Message">
                <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="profile-action-plane-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="m3 11 18-8-7 18-3.5-7.5L3 11Z" fill="none" stroke="url(#profile-action-plane-gradient)" strokeWidth="1.8" strokeLinejoin="round"/><path d="m10.5 13.5 4-4" fill="none" stroke="url(#profile-action-plane-gradient)" strokeWidth="1.8" strokeLinecap="round"/></svg>
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
