"use client";

/* eslint-disable @next/next/no-img-element -- Images are served directly from Supabase; keep delivery independent of Next.js image optimization. */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { PROFILE_GROUPS, type ProfileFieldDefinition } from "@/lib/profile-fields";
import { calculateSimilaritySummary, rankRecommendationCandidates } from "@/lib/compatibility";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";
import { DonationNavLink } from "@/app/components/donation-nav-link";
import { SuperLikesBalance } from "@/app/components/super-likes-balance";
import { formatLocationDistance } from "@/lib/location-distance";
import { DirectMessageModal } from "@/app/components/direct-message-modal";

type DiscoveryProfile = { profile_id: number; public_data: Record<string, unknown> };
type DiscoveryPhoto = { profile_id: number; photo_path: string; photo_position: number };
const filterGroups = PROFILE_GROUPS.map((group) => {
  if ("subgroups" in group) return { title: group.title, groups: group.subgroups };
  if (group.title === "Basic") {
    return {
      title: group.title,
      groups: [
        { title: "Personal information", fields: group.fields.filter((field) => field.id === "basics.age") },
        { title: "Relationships", fields: group.fields.filter((field) => field.id.startsWith("basics.relationship") || field.id === "basics.looking_for" || field.id === "basics.sexuality") },
      ],
    };
  }
  return { title: group.title, groups: [{ title: "", fields: group.fields }] };
});

function buildFilterPayload(values: Record<string, string | string[]>) {
  const payload: Record<string, string | string[] | { min?: number; max?: number }> = {};
  const age: { min?: number; max?: number } = {};
  const minAge = values["basics.age.min"];
  const maxAge = values["basics.age.max"];
  if (typeof minAge === "string" && minAge.trim()) age.min = Number(minAge);
  if (typeof maxAge === "string" && maxAge.trim()) age.max = Number(maxAge);
  if (age.min !== undefined || age.max !== undefined) payload["basics.age"] = age;
  for (const [fieldId, value] of Object.entries(values)) {
    if (fieldId.startsWith("basics.age.") || fieldId === "basics.distance_km") continue;
    if (Array.isArray(value)) {
      const selected = value.filter((option) => option.trim().length > 0);
      if (selected.length) payload[fieldId] = selected;
    } else if (value.trim()) {
      payload[fieldId] = value.trim();
    }
  }
  return payload;
}

function MultiSelectFilter({
  label,
  options,
  selected,
  onToggle,
  optionLabels,
}: {
  label: string;
  options: readonly string[];
  selected: string[];
  onToggle: (option: string) => void;
  optionLabels?: Readonly<Record<string, string>>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const searchId = "multi-filter-search-" + label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const filteredOptions = options.filter((option) => (optionLabels?.[option] ?? option).toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className={"discovery-multi-select " + (isOpen ? "open" : "")}>
      <div className="discovery-multi-select-box">
        {selected.map((option) => (
          <button
            type="button"
            className="discovery-multi-select-option discovery-selected-option selected"
            key={option}
            aria-pressed="true"
            aria-label={"Remove " + (optionLabels?.[option] ?? option)}
            onClick={() => onToggle(option)}
          >
            {optionLabels?.[option] ?? option}
          </button>
        ))}
        <button
          type="button"
          className={"discovery-multi-select-trigger " + (selected.length ? "has-selection" : "is-empty")}
          aria-expanded={isOpen}
          aria-label={selected.length ? "Add another option for " + label : "Select " + label}
          onClick={() => setIsOpen((open) => !open)}
        >
          {!selected.length && <span className="discovery-multi-select-trigger-label">Select...</span>}
          <span className="discovery-multi-select-trigger-icon" aria-hidden="true">{isOpen ? "−" : "+"}</span>
        </button>
      </div>
      {isOpen && (
        <div className="discovery-multi-select-menu">
          <label className="discovery-multi-select-search" htmlFor={searchId}>
            <span className="sr-only">Search options for {label}</span>
            <input id={searchId} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search options..." autoComplete="off" />
          </label>
          <div className="discovery-multi-select-options" role="group" aria-label={"Options for " + label}>
            {filteredOptions.map((option) => {
              const active = selected.includes(option);
              return (
                <button
                  type="button"
                  className={"discovery-multi-select-option " + (active ? "selected" : "")}
                  key={option}
                  aria-pressed={active}
                  onClick={() => onToggle(option)}
                >
                  {optionLabels?.[option] ?? option}
                </button>
              );
            })}
            {filteredOptions.length === 0 && <span className="discovery-multi-select-empty">No options found.</span>}
          </div>
        </div>
      )}
    </div>
  );
}

function AgeRangeFilter({ minValue, maxValue, onChange }: { minValue: string; maxValue: string; onChange: (field: string, value: string) => void }) {
  const min = Math.max(18, Math.min(100, Number(minValue) || 18));
  const max = Math.max(min, Math.min(100, Number(maxValue) || 100));
  const left = ((min - 18) / 82) * 100;
  const width = ((max - min) / 82) * 100;
  return (
    <div className="age-range-control">
      <div className="age-range-values"><span>{minValue || "18"} years</span><span>{maxValue || "100"} years</span></div>
      <div className="age-range-slider" style={{ "--age-range-left": left + "%", "--age-range-width": width + "%" } as React.CSSProperties}>
        <div className="age-range-track">
          <div className="age-range-selected" />
        </div>
        <input aria-label="Minimum age" type="range" min={18} max={100} step={1} value={min} onChange={(event) => onChange("basics.age.min", String(Math.min(Number(event.target.value), max)))} />
        <input aria-label="Maximum age" type="range" min={18} max={100} step={1} value={max} onChange={(event) => onChange("basics.age.max", String(Math.max(Number(event.target.value), min)))} />
      </div>
    </div>
  );
}

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><img src="/incluna-logo.svg" alt="" /></span>;
}

function ProfileSwitcher({ profile, previousProfile, nextProfile, profileCount, profileIndex, hasSearched, photoPaths, previousPhotoPath, nextPhotoPath, activePhotoIndex, isActing, canLike, actionNotice, likedYou, viewerIsDiscoverable, ownProfileId, onRemoveProfile, onChangeProfile, onChangePhoto, onLike, onPass, onSuperLike, onMessage }: { ownProfileId: number | null; onRemoveProfile: (profileId: number) => void; profile: DiscoveryProfile | null; previousProfile: DiscoveryProfile | null; nextProfile: DiscoveryProfile | null; profileCount: number; profileIndex: number; hasSearched: boolean; photoPaths: string[]; previousPhotoPath: string | null; nextPhotoPath: string | null; activePhotoIndex: number; isActing: boolean; canLike: boolean; actionNotice: string; likedYou: boolean; viewerIsDiscoverable: boolean | null; onChangeProfile: (direction: number) => void; onChangePhoto: (index: number) => void; onLike: () => void; onPass: () => void; onSuperLike: () => void; onMessage: () => void }) {
  const activePhoto = activePhotoIndex;
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const activePhotoPath = photoPaths[activePhoto] ?? null;
  const photoUrl = (path: string) => "/api/discovery-photos?path=" + encodeURIComponent(path);
  const publicName = typeof profile?.public_data.Name === "string" ? profile.public_data.Name : "Profile without a public name";
  const isVerified = profile?.public_data.Verified === true;
  const distanceLabel = typeof profile?.public_data.Distance === "string"
    ? formatLocationDistance(profile.public_data.Distance)
    : null;
  const profileDetails = [profile?.public_data.Age].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
  const previewLabel = (item: DiscoveryProfile | null) => {
    const name = typeof item?.public_data.Name === "string" ? item.public_data.Name : "Profile";
    const details = [item?.public_data.Age].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
    return details ? name + " · " + details : name;
  };
  const previewCard = (item: DiscoveryProfile | null, imagePath: string | null, side: "left" | "right") => item ? (
    <div className={"neighbor-card neighbor-" + side} aria-hidden="true">
      {imagePath ? <img className="neighbor-card-image" src={photoUrl(imagePath)} alt="" loading="lazy" decoding="async" /> : <div className="neighbor-photo"><span>i</span></div>}
      <div className="neighbor-card-caption"><strong>{previewLabel(item)}</strong></div>
      {typeof item.public_data.Distance === "string" && <span className="profile-distance-badge">{formatLocationDistance(item.public_data.Distance)}</span>}
    </div>
  ) : null;

  return (
    <section className="switcher-section" id="visualizador-perfis" aria-label="Recommended profile viewer">
      <div className="switcher-heading">
        <div>
          <span className="eyebrow">DISCOVER AT YOUR OWN PACE</span>
          <h2>One person at a time.</h2>
        </div>
        <span className="switcher-count">{profileCount ? (profileIndex + 1) + " / " + profileCount : "— / —"}</span>
      </div>

      <div className="profile-stage">
        {previewCard(previousProfile, previousPhotoPath, "left")}

        <button className="switch-arrow previous" type="button" onClick={() => onChangeProfile(-1)} disabled={profileCount < 2 || profileIndex === 0 || isActing} aria-label="Back to previous profile">
          <span>‹</span>
        </button>

        <div className="main-profile-frame" onTouchStart={(event) => { const touch = event.touches[0]; touchStart.current = { x: touch.clientX, y: touch.clientY }; }} onTouchEnd={(event) => { const start = touchStart.current; touchStart.current = null; if (!start || isActing) return; const touch = event.changedTouches[0]; const dx = touch.clientX - start.x; const dy = touch.clientY - start.y; if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.25) onChangeProfile(dx < 0 ? 1 : -1); }}>
          {profile && <ProfileActionMenu targetProfileId={profile.profile_id} ownProfileId={ownProfileId} context="discovery" disabled={isActing} onComplete={(action) => { if (action === "block") onRemoveProfile(profile.profile_id); }} />}
          <div className="main-photo">
            {profile && <Link className="main-photo-profile-link" href={"/perfil/" + profile.profile_id} aria-label={"View profile of " + publicName} />}
            {activePhotoPath ? <img className="discovery-main-photo-image" src={photoUrl(activePhotoPath)} alt={"Photo " + (activePhoto + 1) + " of " + publicName} fetchPriority="high" decoding="async" /> : <div className="photo-placeholder-mark">i</div>}
            
            {distanceLabel && <span className="profile-distance-badge">{distanceLabel}</span>}
            <div className="photo-caption">
              <span className="photo-eyebrow">YOUR NEXT CONNECTION</span>
              <strong>{profile ? publicName : hasSearched ? "No profiles available" : "Waiting for search"} {isVerified && <span className="profile-verified-badge">✓ Verified</span>} <span>{profileDetails}</span></strong>{likedYou && <span className="discovery-liked-you-tag">♡ This person liked you</span>}
            </div>
            {!profile && <span className="photo-status">{hasSearched ? "No profiles found with these filters" : "Apply filters to start searching"}</span>}
          <div className="photo-thumbnails" aria-label="Other profile photos">
            {Array.from({ length: 5 }, (_, index) => {
              const path = photoPaths[index];
              return (
                <button
                  className={`thumbnail-slot ${activePhoto === index ? "selected" : ""} ${path ? "" : "is-empty"}`}
                  key={index}
                  type="button"
                  onClick={() => path && onChangePhoto(index)}
                  disabled={!path}
                  aria-label={path ? `Show photo ${index + 1}` : `Photo ${index + 1} unavailable`}
                  aria-pressed={activePhoto === index}
                >
                  {path ? <img src={photoUrl(path)} alt="" loading="lazy" decoding="async" /> : <span aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          </div>

          <div className="profile-card-actions" aria-label="Profile actions">
            <button className="profile-action-circle profile-action-pass" type="button" onClick={onPass} disabled={!profile || isActing} aria-label="Pass on this profile" title="Pass">
              <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="action-x-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="m7 7 10 10M17 7 7 17" fill="none" stroke="url(#action-x-gradient)" strokeWidth="2" strokeLinecap="round"/></svg>
            </button>
            <button className="profile-action-circle profile-action-super-like" type="button" onClick={onSuperLike} disabled={!profile || !canLike || isActing} aria-label="Send a Super Like" title="Super Like">
              <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="action-star-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="m12 3 2.75 5.57 6.15.9-4.45 4.34 1.05 6.13L12 17.05l-5.5 2.89 1.05-6.13L3.1 9.47l6.15-.9L12 3Z" fill="none" stroke="url(#action-star-gradient)" strokeWidth="1.8" strokeLinejoin="round"/></svg>
            </button>
            <button className="profile-action-circle profile-action-like" type="button" onClick={onLike} disabled={!profile || !canLike || isActing} aria-label="Like this profile" title="Like">
              <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="action-heart-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="M20.8 8.8c0 5-8.8 11-8.8 11s-8.8-6-8.8-11A4.8 4.8 0 0 1 12 6a4.8 4.8 0 0 1 8.8 2.8Z" fill="none" stroke="url(#action-heart-gradient)" strokeWidth="1.8" strokeLinejoin="round"/></svg>
            </button>
            <button className="profile-action-circle profile-action-message" type="button" onClick={onMessage} disabled={!profile || !canLike || isActing} aria-label="Send a direct message" title="Message">
              <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="action-plane-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="m3 11 18-8-7 18-3.5-7.5L3 11Z" fill="none" stroke="url(#action-plane-gradient)" strokeWidth="1.8" strokeLinejoin="round"/><path d="m10.5 13.5 4-4" fill="none" stroke="url(#action-plane-gradient)" strokeWidth="1.8" strokeLinecap="round"/></svg>
            </button>
          </div>
        </div>

        <button className="switch-arrow next" type="button" onClick={() => onChangeProfile(1)} disabled={profileCount < 2 || profileIndex >= profileCount - 1 || isActing} aria-label="Go to the next profile">
          <span>›</span>
        </button>

        {previewCard(nextProfile, nextPhotoPath, "right")}
      </div>

      {viewerIsDiscoverable === false && <p className="profile-visibility-warning" role="status">Your profile is not public. You can like other people, but they will not see your like in “People Who Like You” while your profile remains private.</p>}
      {actionNotice && <p className="profile-action-notice" role="status" aria-live="polite">{actionNotice}</p>}
      <p className="switcher-hint">Use the arrows to navigate or the card buttons to like or pass. Nearby profiles remain blurred until selected.</p>
    </section>
  );
}

function ProfileInformation({ profile, viewerProfileData }: { profile: DiscoveryProfile | null; viewerProfileData: Record<string, unknown> | null }) {
  const visibleGroups = profile
    ? PROFILE_GROUPS.map((group) => ({
        title: group.title,
        fields: ("subgroups" in group ? group.subgroups.flatMap((subgroup) => subgroup.fields) : group.fields)
          .filter((field) => {
            if (["basics.display_name", "basics.age", "basics.city"].includes(field.id)) return false;
            const value = profile.public_data[field.key];
            return (typeof value === "string" && value.trim() !== "" && value !== "Don't know")
              || typeof value === "number";
          }),
      })).filter((group) => group.fields.length > 0)
    : [];
  const similaritySummary = calculateSimilaritySummary(viewerProfileData, profile?.public_data ?? null);
  const matchCategories = similaritySummary.indicators;
  const compatibilityGroups = [
    { id: "goals", label: "Goals", description: "What each person is looking for", score: similaritySummary.categories.find((item) => item.id === "goals")?.score ?? null, indicators: matchCategories.filter((item) => item.id.startsWith("basics.")) },
    { id: "signs", label: "Zodiac signs", description: "Similarity between astrological classifications", score: similaritySummary.categories.find((item) => item.id === "signs")?.score ?? null, indicators: matchCategories.filter((item) => item.id === "lifestyle.zodiac" || item.id === "lifestyle.chinese_zodiac") },
    { id: "personality", label: "Personality", description: "Similarity between personality systems", score: similaritySummary.categories.find((item) => item.id === "personality")?.score ?? null, indicators: matchCategories.filter((item) => item.id.startsWith("personality.")) },
  ].filter((group) => group.score !== null && group.indicators.length > 0);

  return (
    <section className="profile-information">
      <div className="profile-information-heading">
        <div className="profile-information-heading-main">
          <div>
            <span className="eyebrow">BEYOND FIRST IMPRESSIONS</span>
            <h2>Get to know them better</h2>
          </div>
          {profile && (
            <Link className="profile-information-open-link" href={"/perfil/" + profile.profile_id} aria-label="View full profile" title="View full profile">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h6v6M19 5l-9 9"/><path d="M18 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>
            </Link>
          )}
        </div>
        <span className="private-note">Information shared by this person</span>
      </div>
      <div className="match-overview" aria-label="Similarity categories">
        <div className="match-overview-heading">
          <strong>Similarity between answers</strong>
          <span>A descriptive measure, not a relationship prediction</span>
        </div>
        <div className="match-overall-score">
          <div><span>Overall similarity</span><strong>{similaritySummary.overallScore === null ? "—" : similaritySummary.overallScore + "%"}</strong></div>
          <p>{similaritySummary.overallScore === null ? (similaritySummary.availableCategoryCount === 1 ? "Data is available in only 1 of the 3 categories. At least 2 categories are required to calculate an overall measure." : "There are not enough shared public answers to calculate an overall measure yet.") : "Calculated with equal weighting across " + similaritySummary.availableCategoryCount + " of 3 available categories."}</p>
        </div>
        {compatibilityGroups.length ? compatibilityGroups.map((group) => (
          <details className="match-category" key={group.id}>
            <summary>
              <span className="match-category-copy"><strong>{group.label}</strong><small>{group.description}</small></span>
              <span className="match-category-count">{group.indicators.length} {group.indicators.length === 1 ? "comparison" : "comparisons"}</span>
              <span className="match-category-score">{group.score}%</span>
              <i aria-hidden="true" />
            </summary>
            <div className="match-category-indicators">
              {group.indicators.map((indicator) => (
                <div className="match-row" key={indicator.id}>
                  <div className="match-row-copy">
                    <strong>{indicator.label}</strong>
                    <small>{indicator.detail}</small>
                    <small className="match-coverage">{indicator.coverage}</small>
                  </div>
                  <div className="match-row-meter" {...(indicator.score === null ? {} : { role: "progressbar", "aria-label": indicator.label + ": " + indicator.score + "%", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": indicator.score })}>
                    <span style={{ width: indicator.score === null ? "0%" : indicator.score + "%" }} />
                  </div>
                  <span className="match-row-value">{indicator.score === null ? "—" : indicator.score + "%"}</span>
                </div>
              ))}
            </div>
          </details>
        )) : <p className="match-no-data">No shared public answers to compare.</p>}

        <p className="match-disclaimer">The three categories have equal weight. Within Personality, related systems are grouped to reduce duplicate counting. Missing or private answers are ignored; zodiac signs are for entertainment only. Similarity does not imply attraction or predict relationship quality.</p>
      </div>
      {profile && visibleGroups.length > 0 ? (
        <div className="information-public-categories">
          {visibleGroups.map((group, index) => (
            <details className="information-public-category" key={group.title} open={index === 0}>
              <summary>
                <strong>{group.title}</strong>
                <span>{group.fields.length} {group.fields.length === 1 ? "type" : "types"}</span>
                <i aria-hidden="true" />
              </summary>
              <div className="information-public-grid">
                {group.fields.map((field) => (
                  <div className="information-public-field" key={field.id}>
                    <span>{field.label}</span>
                    <strong>{field.optionLabels?.[String(profile.public_data[field.key])] ?? String(profile.public_data[field.key])}</strong>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </div>
      ) : (
        <div className="information-empty">
          <span className="information-symbol">✧</span>
          <div>
            <strong>{profile ? "This person has not shared any other details." : "Profile information appears here."}</strong>
            <p>Personality, interests, values, and lifestyle — only the information this person chooses to make public.</p>
          </div>
        </div>
      )}
    </section>
  );
}

type InteractionProfile = { profile_id: number; public_data: Record<string, unknown> };
type InteractionCacheEntry = { incoming: InteractionProfile[]; matches: InteractionProfile[]; sent: InteractionProfile[]; photos: Record<number, string>; expiresAt: number };
const interactionCache = new Map<number, InteractionCacheEntry>();
if (typeof window !== "undefined") window.addEventListener("incluna:interactions-changed", () => interactionCache.clear());

function InteractionCarousel({ items, kind, photos, busyProfileId, ownProfileId, onLikeBack, onPass, onSuperLike, onMessage, onActionComplete }: {
  items: InteractionProfile[];
  kind: "incoming" | "match" | "sent";
  photos: Record<number, string>;
  busyProfileId: number | null;
  ownProfileId: number | null;
  onActionComplete: (profile: InteractionProfile, action: "unmatch" | "cancel-like" | "block" | "report") => void;
  onLikeBack: (profile: InteractionProfile) => void;
  onPass: (profile: InteractionProfile) => void;
  onSuperLike: (profile: InteractionProfile) => void;
  onMessage: (profile: InteractionProfile) => void;
}) {
  const [page, setPage] = useState(0);
  const pageSize = 3;
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  useEffect(() => { setPage((current) => Math.min(current, pageCount - 1)); }, [pageCount]);
  const visible = items.slice(page * pageSize, page * pageSize + pageSize);
  return (
    <div className="interaction-carousel">
      <button className="interaction-carousel-arrow" type="button" aria-label="Previous profiles" onClick={() => setPage((current) => Math.max(0, current - 1))} disabled={page === 0}>‹</button>
      <div className="interaction-profile-grid">
        {visible.map((item) => {
          const name = typeof item.public_data.Name === "string" ? item.public_data.Name : "Profile";
          const isVerified = item.public_data.Verified === true;
          const details = [item.public_data.Age].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
          const photoPath = photos[item.profile_id];
          return (
            <article className="interaction-profile-card" key={item.profile_id}>
              <ProfileActionMenu targetProfileId={item.profile_id} ownProfileId={ownProfileId} context={kind === "match" ? "match" : kind === "sent" ? "sent-like" : "incoming"} disabled={busyProfileId !== null} onComplete={(action) => onActionComplete(item, action)} />
              <Link className="profile-card-click-overlay" href={"/perfil/" + item.profile_id} aria-label={"View profile of " + name} />
              <div className="interaction-profile-photo">
                {photoPath ? <img src={"/api/discovery-photos?path=" + encodeURIComponent(photoPath)} alt="" loading="lazy" decoding="async" /> : <span className="recommendation-card-placeholder">i</span>}
                <span className="interaction-profile-tag">{kind === "match" ? "Match" : kind === "sent" ? "Like sent" : "Liked you"}</span>
              </div>
              <div className="interaction-profile-body">
                <div><strong>{name}{isVerified && <span className="profile-verified-badge">✓ Verified</span>}</strong><span>{details || "Limited public information"}</span></div>
                {kind === "incoming" ? <div className="interaction-incoming-actions" aria-label="Profile actions">
                  <button className="profile-action-circle profile-action-pass" type="button" onClick={() => onPass(item)} disabled={busyProfileId !== null} aria-label="Pass on this profile" title="Pass">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id={"incoming-x-gradient-" + item.profile_id} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="m7 7 10 10M17 7 7 17" fill="none" stroke={"url(#incoming-x-gradient-" + item.profile_id + ")"} strokeWidth="2" strokeLinecap="round"/></svg>
                  </button>
                  <button className="profile-action-circle profile-action-super-like" type="button" onClick={() => onSuperLike(item)} disabled={busyProfileId !== null} aria-label="Send a Super Like" title="Super Like">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id={"incoming-star-gradient-" + item.profile_id} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="m12 3 2.75 5.57 6.15.9-4.45 4.34 1.05 6.13L12 17.05l-5.5 2.89 1.05-6.13L3.1 9.47l6.15-.9L12 3Z" fill="none" stroke={"url(#incoming-star-gradient-" + item.profile_id + ")"} strokeWidth="1.8" strokeLinejoin="round"/></svg>
                  </button>
                  <button className="profile-action-circle profile-action-like" type="button" onClick={() => onLikeBack(item)} disabled={busyProfileId !== null} aria-label="Like this profile" title="Like">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id={"incoming-heart-gradient-" + item.profile_id} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="M20.8 8.8c0 5-8.8 11-8.8 11s-8.8-6-8.8-11A4.8 4.8 0 0 1 12 6a4.8 4.8 0 0 1 8.8 2.8Z" fill="none" stroke={"url(#incoming-heart-gradient-" + item.profile_id + ")"} strokeWidth="1.8" strokeLinejoin="round"/></svg>
                  </button>
                  <button className="profile-action-circle profile-action-message" type="button" onClick={() => onMessage(item)} disabled={busyProfileId !== null} aria-label="Send a direct message" title="Message">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id={"incoming-plane-gradient-" + item.profile_id} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00e5ff"/><stop offset=".52" stopColor="#a855f7"/><stop offset="1" stopColor="#ff2d95"/></linearGradient></defs><path d="m3 11 18-8-7 18-3.5-7.5L3 11Z" fill="none" stroke={"url(#incoming-plane-gradient-" + item.profile_id + ")"} strokeWidth="1.8" strokeLinejoin="round"/><path d="m10.5 13.5 4-4" fill="none" stroke={"url(#incoming-plane-gradient-" + item.profile_id + ")"} strokeWidth="1.8" strokeLinecap="round"/></svg>
                  </button>
                </div> : <span className="interaction-match-confirmed">{kind === "match" ? "Mutual interest" : "You liked this profile"}</span>}
              </div>
            </article>
          );
        })}
      </div>
      <button className="interaction-carousel-arrow" type="button" aria-label="Next profiles" onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))} disabled={page >= pageCount - 1}>›</button>
      {pageCount > 1 && <span className="interaction-carousel-page">{page + 1} / {pageCount}</span>}
    </div>
  );
}

function InteractionSections({ viewerProfileId }: { viewerProfileId: number | null }) {
  const [incomingLikes, setIncomingLikes] = useState<InteractionProfile[]>([]);
  const [matches, setMatches] = useState<InteractionProfile[]>([]);
  const [sentLikes, setSentLikes] = useState<InteractionProfile[]>([]);
  const [photos, setPhotos] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyProfileId, setBusyProfileId] = useState<number | null>(null);
  const [loadError, setLoadError] = useState("");
  const [matchCelebration, setMatchCelebration] = useState(false);
  const [directMessageProfile, setDirectMessageProfile] = useState<InteractionProfile | null>(null);
  const loadInFlight = useRef<Promise<void> | null>(null);
  const celebrationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadInteractions = useCallback(async (force = false) => {
    if (viewerProfileId === null) { setLoading(false); return; }
    const cached = interactionCache.get(viewerProfileId);
    if (!force && cached && cached.expiresAt > Date.now()) {
      setIncomingLikes(cached.incoming); setMatches(cached.matches); setSentLikes(cached.sent); setPhotos(cached.photos); setLoading(false); return;
    }
    if (loadInFlight.current) return loadInFlight.current;
    const task = (async () => {
      setLoading(true);
      setLoadError("");
      try {
        const supabase = createClient();
        const [incomingResult, matchesResult, sentResult] = await Promise.all([
          supabase.rpc("list_incoming_likes"),
          supabase.rpc("list_my_matches"),
          supabase.rpc("list_my_sent_likes"),
        ]);
        if (incomingResult.error) throw incomingResult.error;
        if (matchesResult.error) throw matchesResult.error;
        if (sentResult.error) throw sentResult.error;
        const incoming = (incomingResult.data ?? []) as InteractionProfile[];
        const mutual = (matchesResult.data ?? []) as InteractionProfile[];
        const sent = (sentResult.data ?? []) as InteractionProfile[];
        setIncomingLikes(incoming);
        setMatches(mutual);
        setSentLikes(sent);
        const allowedIds = [...new Set([...incoming, ...mutual, ...sent].map((item) => item.profile_id))];
        if (allowedIds.length) {
          const photoResult = await supabase.rpc("discover_profile_photos_for_profiles", { p_profile_ids: allowedIds });
          if (photoResult.error) throw photoResult.error;
          const nextPhotos: Record<number, string> = {};
          const orderedPhotos = [...((photoResult.data ?? []) as DiscoveryPhoto[])].sort((a, b) => a.photo_position - b.photo_position);
          for (const photo of orderedPhotos) if (!nextPhotos[photo.profile_id]) nextPhotos[photo.profile_id] = photo.photo_path;
          setPhotos(nextPhotos);
          interactionCache.set(viewerProfileId, { incoming, matches: mutual, sent, photos: nextPhotos, expiresAt: Date.now() + 90_000 });
        } else {
          setPhotos({});
          interactionCache.set(viewerProfileId, { incoming, matches: mutual, sent, photos: {}, expiresAt: Date.now() + 90_000 });
        }
      } catch (error) {
        console.error("Could not load likes and matches", error);
        setLoadError("Could not load your connections right now. Try refreshing.");
      } finally {
        setLoading(false);
      }
    })();
    loadInFlight.current = task;
    try { await task; } finally { if (loadInFlight.current === task) loadInFlight.current = null; }
  }, [viewerProfileId]);

  useEffect(() => { void loadInteractions(); }, [loadInteractions]);
  useEffect(() => {
    const refresh = () => {
      void (async () => {
        interactionCache.delete(viewerProfileId ?? -1);
        if (loadInFlight.current) await loadInFlight.current;
        await loadInteractions(true);
      })();
    };
    window.addEventListener("incluna:interactions-changed", refresh);
    return () => window.removeEventListener("incluna:interactions-changed", refresh);
  }, [loadInteractions, viewerProfileId]);
  useEffect(() => () => { if (celebrationTimer.current) clearTimeout(celebrationTimer.current); }, []);

  async function passIncoming(profile: InteractionProfile) {
    if (viewerProfileId === null || busyProfileId !== null) return;
    setBusyProfileId(profile.profile_id);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("pass_profile", { p_target_profile_id: profile.profile_id });
      if (error) throw error;
      setIncomingLikes((current) => current.filter((item) => item.profile_id !== profile.profile_id));
      window.dispatchEvent(new Event("incluna:interactions-changed"));
    } catch (error) {
      console.error("Could not pass incoming like", error);
      setLoadError("Could not pass on this profile. Please try again.");
    } finally {
      setBusyProfileId(null);
    }
  }

  function handleProfileAction(profile: InteractionProfile, action: "unmatch" | "cancel-like" | "block" | "report") {
    if (action === "block" || action === "unmatch") setMatches((current) => current.filter((item) => item.profile_id !== profile.profile_id));
    if (action === "block") setIncomingLikes((current) => current.filter((item) => item.profile_id !== profile.profile_id));
    if (action === "block" || action === "cancel-like") setSentLikes((current) => current.filter((item) => item.profile_id !== profile.profile_id));
  }

  async function likeBack(profile: InteractionProfile) {
    if (viewerProfileId === null || busyProfileId !== null || matchCelebration) return;
    setBusyProfileId(profile.profile_id);
    try {
      const supabase = createClient();
      const result = await supabase.from("likes").insert({ from_id: viewerProfileId, to_id: profile.profile_id });
      if (result.error && result.error.code !== "23505") throw result.error;
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      setMatchCelebration(true);
      if (celebrationTimer.current) clearTimeout(celebrationTimer.current);
      celebrationTimer.current = setTimeout(() => {
        setIncomingLikes((current) => current.filter((item) => item.profile_id !== profile.profile_id));
        setMatches((current) => current.some((item) => item.profile_id === profile.profile_id) ? current : [profile, ...current]);
        setMatchCelebration(false);
        setBusyProfileId(null);
        celebrationTimer.current = null;
      }, 1450);
    } catch (error) {
      console.error("Could not like back", error);
      setLoadError("Could not send the like. Please try again.");
      setBusyProfileId(null);
    }
  }

  async function superLikeIncoming(profile: InteractionProfile) {
    if (viewerProfileId === null || busyProfileId !== null || matchCelebration) return;
    setBusyProfileId(profile.profile_id);
    setLoadError("");
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("send_super_like", { p_target_profile_id: profile.profile_id });
      if (error) throw error;
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      setMatchCelebration(true);
      if (celebrationTimer.current) clearTimeout(celebrationTimer.current);
      celebrationTimer.current = setTimeout(() => {
        setIncomingLikes((current) => current.filter((item) => item.profile_id !== profile.profile_id));
        setMatches((current) => current.some((item) => item.profile_id === profile.profile_id) ? current : [profile, ...current]);
        setMatchCelebration(false);
        setBusyProfileId(null);
        celebrationTimer.current = null;
      }, 1450);
    } catch (error) {
      console.error("Could not send Super Like to incoming profile", error);
      setLoadError(error instanceof Error && error.message.includes("No Super Likes available")
        ? "You have no Super Likes remaining. Purchase options will be available soon."
        : "Could not send your Super Like. Please try again.");
      setBusyProfileId(null);
    }
  }

  function messageIncoming(profile: InteractionProfile) {
    setDirectMessageProfile(profile);
  }

  const refreshButton = <button className="interaction-refresh-icon" type="button" onClick={() => void loadInteractions(true)} disabled={loading || busyProfileId !== null} aria-label="Refresh connections" title="Refresh connections"><span aria-hidden="true">⟳</span></button>;
  return (
    <div className="interaction-sections">
      <section className="strip-section" id="matches">
        <div className="strip-heading"><div><h3>Matches</h3><p>Connections with mutual interest</p></div>{refreshButton}</div>
        {loading ? <div className="empty-strip">Loading your Matches...</div> : matches.length ? <InteractionCarousel items={matches} kind="match" photos={photos} busyProfileId={busyProfileId} ownProfileId={viewerProfileId} onLikeBack={likeBack} onPass={passIncoming} onSuperLike={superLikeIncoming} onMessage={messageIncoming} onActionComplete={handleProfileAction} /> : <div className="empty-strip"><span className="empty-avatar">♡</span><span>Your Matches will appear here when there are mutual likes.</span></div>}
      </section>
      <section className="strip-section" id="curtidas-enviadas">
        <div className="strip-heading"><div><h3>Likes sent</h3><p>Profiles you liked that have not matched with you yet</p></div>{refreshButton}</div>
        {loading ? <div className="empty-strip">Loading sent likes...</div> : sentLikes.length ? <InteractionCarousel items={sentLikes} kind="sent" photos={photos} busyProfileId={busyProfileId} ownProfileId={viewerProfileId} onLikeBack={likeBack} onPass={passIncoming} onSuperLike={superLikeIncoming} onMessage={messageIncoming} onActionComplete={handleProfileAction} /> : <div className="empty-strip"><span className="empty-avatar">♡</span><span>Profiles you like will appear here until a Match occurs.</span></div>}
      </section>
      <section className="strip-section" id="curtidas">
        <div className="strip-heading"><div><h3>People Who Like You</h3><p>People who have shown interest</p></div>{refreshButton}</div>
        {loadError && <p className="interaction-error" role="alert">{loadError}</p>}
        {loading ? <div className="empty-strip">Loading likes...</div> : incomingLikes.length ? <InteractionCarousel items={incomingLikes} kind="incoming" photos={photos} busyProfileId={busyProfileId} ownProfileId={viewerProfileId} onLikeBack={likeBack} onPass={passIncoming} onSuperLike={superLikeIncoming} onMessage={messageIncoming} onActionComplete={handleProfileAction} /> : <div className="empty-strip"><span className="empty-avatar">✧</span><span>When someone likes your profile, they will appear here.</span></div>}
      </section>
      {matchCelebration && <div className="match-celebration" role="status" aria-live="assertive"><span>Match!</span></div>}
      {directMessageProfile && <DirectMessageModal profileId={directMessageProfile.profile_id} profileName={typeof directMessageProfile.public_data.Name === "string" && directMessageProfile.public_data.Name.trim() ? directMessageProfile.public_data.Name.trim() : "this person"} onClose={() => setDirectMessageProfile(null)} onSent={() => setDirectMessageProfile(null)} />}
    </div>
  );
}

export default function HomePage() {
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [mobilePanel, setMobilePanel] = useState<"pages" | "filters" | null>(null);
  const [sidebarScrolling, setSidebarScrolling] = useState(false);
  const [filterValues, setFilterValues] = useState<Record<string, string | string[]>>({});
  const [profiles, setProfiles] = useState<DiscoveryProfile[]>([]);
  const [viewerProfileData, setViewerProfileData] = useState<Record<string, unknown> | null>(null);
  const [viewerProfileId, setViewerProfileId] = useState<number | null>(null);
  const [viewerIsDiscoverable, setViewerIsDiscoverable] = useState<boolean | null>(null);
  const [profileIndex, setProfileIndex] = useState(0);
  const [photoPathsByProfile, setPhotoPathsByProfile] = useState<Record<number, string[]>>({});
  const [likedYouProfileIds, setLikedYouProfileIds] = useState<number[]>([]);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchMessage, setSearchMessage] = useState("Set your preferences and apply filters to find public profiles.");
  const [isActing, setIsActing] = useState(false);
  const [actionNotice, setActionNotice] = useState("");
  const [directMessageProfile, setDirectMessageProfile] = useState<DiscoveryProfile | null>(null);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const searchInFlight = useRef(false);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (mobilePanel === null) return;
    window.history.pushState({ inclunaMobilePanel: true }, "", window.location.pathname + "#mobile-menu");
    const closeOnBack = () => setMobilePanel(null);
    window.addEventListener("popstate", closeOnBack);
    return () => window.removeEventListener("popstate", closeOnBack);
  }, [mobilePanel]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mobileFilters") !== "1") return;
    setMobilePanel("filters");
    params.delete("mobileFilters");
    const query = params.toString();
    window.history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + "#mobile-filters");
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadOwnProfile() {
      try {
        const supabase = createClient();
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) return;
        const { data: profileRows, error } = await supabase.rpc("get_my_profile");
        if (error) throw error;
        const data = (profileRows ?? [])[0] as { id: number; data: Record<string, unknown> | null; is_discoverable: boolean | null } | undefined;
        if (!cancelled) {
          setViewerProfileId(data?.id ?? null);
          setViewerIsDiscoverable(data?.is_discoverable === true);
          setViewerProfileData((data?.data ?? {}) as Record<string, unknown>);
        }
      } catch (error) {
        console.error("Could not load own profile for affinity indicators", error);
        if (!cancelled) setViewerProfileData(null);
      }
    }
    void loadOwnProfile();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (viewerProfileId === null) return;
    let active = true;
    let validating = false;
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let authSubscription: { unsubscribe: () => void } | null = null;

    const clearRealtimeAccess = () => {
      if (!active) return;
      active = false;
      window.clearInterval(sessionTimer);
      if (channel) {
        const currentChannel = channel;
        channel = null;
        void supabase.removeChannel(currentChannel);
      }
      window.location.assign("/login?next=/discovery");
    };

    const refreshUnreadCount = async () => {
      const { data, error } = await supabase.rpc("list_my_conversations");
      if (error) {
        console.error("Could not refresh unread message count", error);
        return;
      }
      const total = (data ?? []).reduce((sum: number, row: { unread_count?: unknown }) => {
        const count = Number(row.unread_count ?? 0);
        return sum + (Number.isSafeInteger(count) && count > 0 ? count : 0);
      }, 0);
      if (active) setUnreadMessagesCount(total);
    };

    const validateSessionAndRefresh = async () => {
      if (!active || validating) return;
      validating = true;
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !sessionData.session?.access_token) {
          clearRealtimeAccess();
          return;
        }
        await supabase.realtime.setAuth(sessionData.session.access_token);
        const { data: sessionIsActive, error: validationError } = await supabase.rpc("session_is_active");
        if (validationError || sessionIsActive !== true) {
          clearRealtimeAccess();
          return;
        }
        await refreshUnreadCount();
      } catch (error) {
        console.error("Could not validate discovery session; closing Realtime access", error);
        clearRealtimeAccess();
      } finally {
        validating = false;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void validateSessionAndRefresh();
    };
    window.addEventListener("focus", validateSessionAndRefresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    // Revalidate the database-backed session, not only the JWT signature.
    const sessionTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") void validateSessionAndRefresh();
    }, 10000);

    authSubscription = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") clearRealtimeAccess();
    }).data.subscription;

    void (async () => {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (!active || sessionError || !sessionData.session?.access_token) {
        clearRealtimeAccess();
        return;
      }
      await supabase.realtime.setAuth(sessionData.session.access_token);
      const { data: sessionIsActive, error: validationError } = await supabase.rpc("session_is_active");
      if (!active) return;
      if (validationError || sessionIsActive !== true) {
        clearRealtimeAccess();
        return;
      }
      await refreshUnreadCount();
      if (!active) return;
      channel = supabase
        .channel("inbox:" + viewerProfileId, { config: { private: true } })
        .on("broadcast", { event: "message" }, () => { void refreshUnreadCount(); })
        .on("broadcast", { event: "conversation_started" }, () => { void refreshUnreadCount(); })
        .subscribe((status) => {
          if (!active) return;
          if (status === "SUBSCRIBED") {
            void refreshUnreadCount();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            console.warn("Unread message Realtime channel status:", status);
          }
        });
    })().catch((error) => {
      console.error("Could not subscribe to unread message notifications", error);
    });

    return () => {
      active = false;
      window.clearInterval(sessionTimer);
      window.removeEventListener("focus", validateSessionAndRefresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      authSubscription?.unsubscribe();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [viewerProfileId]);

  function removeProfileFromDiscovery(profileId: number) {
    const index = profiles.findIndex((item) => item.profile_id === profileId);
    setProfiles((current) => current.filter((item) => item.profile_id !== profileId));
    if (index >= 0 && index <= profileIndex) setProfileIndex((current) => Math.max(0, current - 1));
  }

  function changeProfile(direction: number) {
    setActionNotice("");
    const nextIndex = Math.max(0, Math.min(profiles.length - 1, profileIndex + direction));
    if (nextIndex === profileIndex) return;
    setProfileIndex(nextIndex);
    setActivePhotoIndex(0);
  }

  function animateRemoveCurrentProfile(profileId: number) {
    const nextProfiles = profiles.filter((item) => item.profile_id !== profileId);
    setProfiles(nextProfiles);
    setProfileIndex(Math.min(profileIndex, Math.max(0, nextProfiles.length - 1)));
    if (nextProfiles.length === 0) setSearchMessage("You have already reviewed all profiles in this search. Apply the filters again to refresh.");
    setActivePhotoIndex(0);
  }

  async function passProfile() {
    const profile = profiles[profileIndex];
    if (isActing || !profile) return;
    setIsActing(true);
    setActionNotice("");
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("pass_profile", { p_target_profile_id: profile.profile_id });
      if (error) throw error;
      setActionNotice("Profile moved to Passed profiles.");
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      animateRemoveCurrentProfile(profile.profile_id);
    } catch (error) {
      console.error("Could not save profile pass", error);
      setActionNotice("Could not record your pass. Please try again.");
    } finally {
      setIsActing(false);
    }
  }

  async function likeProfile() {
    const profile = profiles[profileIndex];
    if (!profile || viewerProfileId === null || isActing) return;
    setIsActing(true);
    setActionNotice("");
    try {
      const supabase = createClient();
      const { data: existingLike, error: existingLikeError } = await supabase
        .from("likes")
        .select("to_id")
        .eq("from_id", viewerProfileId)
        .eq("to_id", profile.profile_id)
        .maybeSingle();
      if (existingLikeError) throw existingLikeError;

      if (!existingLike) {
        const { error: likeError } = await supabase.from("likes").insert({
          from_id: viewerProfileId,
          to_id: profile.profile_id,
        });
        if (likeError && likeError.code !== "23505") throw likeError;
      }

      const { data: reciprocalLike, error: reciprocalError } = await supabase
        .from("likes")
        .select("from_id")
        .eq("from_id", profile.profile_id)
        .eq("to_id", viewerProfileId)
        .maybeSingle();
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      if (reciprocalError) {
        console.error("Could not verify reciprocal like", reciprocalError);
        setActionNotice("Like sent. Could not confirm a Match right now.");
      } else if (reciprocalLike) {
        setActionNotice("It is a Match! You liked each other.");
      } else {
        setActionNotice(existingLike ? "You had already liked this profile." : "Like sent.");
      }
      animateRemoveCurrentProfile(profile.profile_id);
    } catch (error) {
      console.error("Could not like discovery profile", error);
      setActionNotice("Could not send the like. Please try again.");
    } finally {
      setIsActing(false);
    }
  }

  async function superLikeProfile() {
    const profile = profiles[profileIndex];
    if (!profile || viewerProfileId === null || isActing) return;
    setIsActing(true);
    setActionNotice("");
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("send_super_like", { p_target_profile_id: profile.profile_id });
      if (error) throw error;
      setActionNotice("");
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      animateRemoveCurrentProfile(profile.profile_id);
    } catch (error) {
      console.error("Could not send Super Like", error);
      setActionNotice(error instanceof Error && error.message.includes("No Super Likes available")
        ? "You have no Super Likes remaining. Purchase options will be available soon."
        : "Could not send your Super Like. Please try again.");
    } finally {
      setIsActing(false);
    }
  }

  function messageProfile() {
    const profile = profiles[profileIndex];
    if (!profile || viewerProfileId === null || isActing) return;
    setDirectMessageProfile(profile);
  }

  async function searchProfiles(nextValues = filterValues) {
    if (isActing || searchInFlight.current) return;
    searchInFlight.current = true;
    setIsSearching(true);
    setSearchMessage("Searching for profiles...");
    try {
      const supabase = createClient();
      const maxDistanceValue = nextValues["basics.distance_km"];
      const maxDistanceKm = typeof maxDistanceValue === "string" && maxDistanceValue ? Number(maxDistanceValue) : null;
      const [{ data, error }, { data: incomingData, error: incomingError }, { data: passedData, error: passedError }, { data: sentLikesData, error: sentLikesError }] = await Promise.all([
        supabase.rpc("discover_profiles_with_distance", { p_filters: buildFilterPayload(nextValues), p_max_distance_km: maxDistanceKm }),
        supabase.rpc("list_incoming_likes"),
        supabase.rpc("list_passed_profiles"),
        supabase.rpc("list_my_sent_likes"),
      ]);
      if (error) throw error;
      if (incomingError) throw incomingError;
      if (passedError) throw passedError;
      if (sentLikesError) throw sentLikesError;
      const passedIds = new Set(((passedData ?? []) as Array<{ profile_id: number }>).map((item) => item.profile_id));
      const sentLikeIds = new Set(((sentLikesData ?? []) as Array<{ profile_id: number }>).map((item) => item.profile_id));
      const results = ((data ?? []) as DiscoveryProfile[]).filter(
        (profile) => !passedIds.has(profile.profile_id) && !sentLikeIds.has(profile.profile_id),
      );
      const profilesWithDistance = results;
      setLikedYouProfileIds(((incomingData ?? []) as InteractionProfile[]).filter((item) => !passedIds.has(item.profile_id)).map((item) => item.profile_id));
      const { data: photoData, error: photoError } = await supabase.rpc("discover_profile_photos");
      if (photoError) console.error("Could not load discoverable profile photos", photoError);
      const nextPhotoPaths: Record<number, string[]> = {};
      for (const photo of [...((photoData ?? []) as DiscoveryPhoto[])].sort((a, b) => a.photo_position - b.photo_position)) {
        if (!results.some((profile) => profile.profile_id === photo.profile_id)) continue;
        (nextPhotoPaths[photo.profile_id] ??= []).push(photo.photo_path);
      }
      setPhotoPathsByProfile(nextPhotoPaths);
      setActivePhotoIndex(0);
      setHasSearched(true);
      setProfiles(profilesWithDistance);
      setProfileIndex(0);
      setActionNotice("");
      setSearchMessage(results.length ? results.length + " profile(s) found with compatible public information." : "No public profiles found with these criteria. Try broadening your filters.");
    } catch (error) {
      const errorDetails = error && typeof error === "object" ? error as { message?: unknown; code?: unknown } : null;
      const message = error instanceof Error
        ? error.message
        : typeof errorDetails?.message === "string"
          ? errorDetails.message
          : String(error);
      console.error("Discovery search failed", {
        message,
        code: typeof errorDetails?.code === "string" ? errorDetails.code : undefined,
      });
      setSearchMessage(message.includes("Set your location")
        ? "Set your location in your profile before filtering by distance."
        : "Could not complete the search right now. Please try again.");
    } finally {
      setIsSearching(false);
      searchInFlight.current = false;
    }
  }

  function updateFilter(fieldId: string, value: string) {
    setFilterValues((current) => ({ ...current, [fieldId]: value }));
  }

  function toggleFilterOption(fieldId: string, option: string) {
    setFilterValues((current) => {
      const selected = Array.isArray(current[fieldId]) ? current[fieldId] as string[] : [];
      const next = selected.includes(option)
        ? selected.filter((value) => value !== option)
        : [...selected, option];
      const updated = { ...current };
      if (next.length) updated[fieldId] = next;
      else delete updated[fieldId];
      return updated;
    });
  }

  function getTextFilterValue(fieldId: string) {
    const value = filterValues[fieldId];
    return typeof value === "string" ? value : "";
  }

  function handleSidebarScroll() {
    setSidebarScrolling(true);
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => setSidebarScrolling(false), 700);
  }

  return (
    <main className="app-shell discovery-app-shell">
      <aside
        className={"sidebar " + (filtersOpen || mobilePanel === "filters" ? "" : "is-collapsed") + (sidebarScrolling ? " is-scrolling" : "") + (mobilePanel === "filters" ? " mobile-filter-open" : "")}
        onScroll={handleSidebarScroll}
      >
        <a className="brand" href="#" aria-label="Incluna home">
          <BrandMark />
          <span>Incluna</span>
        </a>
        <button className="sidebar-toggle" type="button" onClick={() => setFiltersOpen((open) => !open)} aria-label={filtersOpen ? "Collapse filters" : "Expand filters"} aria-expanded={filtersOpen} title={filtersOpen ? "Collapse filters" : "Expand filters"}><span aria-hidden="true">{filtersOpen ? "←" : "→"}</span></button>

        <div className="sidebar-intro">
          <span className="eyebrow">FIND YOUR CONNECTION</span>
          <h1>Connections that make sense.</h1>
          <p>More connection. Less judgment.</p>
        </div>

        <nav className="main-nav" aria-label="Main navigation">
          <a className="nav-link active" href="#descobrir" aria-current="page"><span>◈</span> Discover</a>
          <Link className="nav-link" href="/recomendacoes"><span>✧</span> Recommendations</Link>
          <Link className="nav-link" href="/perfis-passados"><span>↶</span> Passed profiles</Link>
          <Link className="nav-link" href="/matches"><span>♡</span> Matches</Link>
          <Link className="nav-link" href="/curtidas-recebidas"><span>↙</span> People Who Like You</Link>
          <Link className="nav-link" href="/curtidas-enviadas"><span>↗</span> Likes sent</Link>
          <Link className="nav-link" href="/super-likes"><span>★</span> Super Likes</Link>
          <Link className="nav-link" href="/pessoas-bloqueadas"><span>⊘</span> Blocked people</Link>
        </nav>

        <div className="filter-panel" id="configuracoes">
          <div className="filter-heading">
            <div>
              <span className="eyebrow">YOUR SEARCH</span>
              <h2>Preferences</h2>
            </div>
            <span className="filter-icon">⌘</span>
          </div>
          {filterGroups.map((filter) => (
            <details className="filter-item" key={filter.title}>
              <summary><span>{filter.title}</span><span className="filter-chevron" aria-hidden="true" /></summary>
              <div className="filter-subgroups">
                {filter.groups.map((group) => {
                  const fields = (
                    <div className="discovery-filter-fields">
                      {group.fields.filter((field: ProfileFieldDefinition) => field.id !== "basics.display_name").map((field: ProfileFieldDefinition) => (
                        <div className="discovery-filter-control" key={field.id}>
                          {field.type === "select" ? <span className="discovery-filter-label">{field.label}</span> : <label htmlFor={field.id === "basics.age" ? "filter-basics-age-min" : "filter-" + field.id}>{field.label}</label>}
                          {field.id === "basics.age" ? (
                            <AgeRangeFilter minValue={getTextFilterValue("basics.age.min")} maxValue={getTextFilterValue("basics.age.max")} onChange={updateFilter} />
                          ) : (
                            <MultiSelectFilter
                              label={field.label}
                              options={field.options ?? []}
                              selected={Array.isArray(filterValues[field.id]) ? filterValues[field.id] as string[] : []}
                              onToggle={(option) => toggleFilterOption(field.id, option)}
                              optionLabels={field.optionLabels}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  );
                  return group.title ? (
                    <details className="filter-subgroup" key={group.title}>
                      <summary><span>{group.title}</span><span className="filter-chevron" aria-hidden="true" /></summary>
                      {fields}
                    </details>
                  ) : <div className="filter-subgroup filter-subgroup-flat" key={filter.title + "-fields"}>{fields}</div>;
                })}
              </div>
            </details>
          ))}
          <details className="filter-item">
            <summary><span>Distance</span><span className="filter-chevron" aria-hidden="true" /></summary>
            <div className="filter-subgroups">
              <div className="discovery-filter-control">
                <label htmlFor="filter-basics-distance">Maximum distance</label>
                <small className="discovery-distance-hint">When you set a distance limit, profiles are shown from nearest to farthest.</small>
                <select
                  id="filter-basics-distance"
                  value={getTextFilterValue("basics.distance_km")}
                  onChange={(event) => updateFilter("basics.distance_km", event.target.value)}
                >
                  <option value="">Any distance</option>
                  <option value="10">Up to 10 km</option>
                  <option value="25">Up to 25 km</option>
                  <option value="50">Up to 50 km</option>
                  <option value="100">Up to 100 km</option>
                  <option value="250">Up to 250 km</option>
                  <option value="500">Up to 500 km</option>
                </select>
              </div>
            </div>
          </details>
          <div className="discovery-filter-actions">
            <button type="button" onClick={() => { setFilterValues({}); void searchProfiles({}); }} disabled={isSearching || isActing}>Clear filters</button>
            <button type="button" className="apply-discovery-filters" onClick={() => void searchProfiles()} disabled={isSearching || isActing}>{isSearching ? "Searching..." : "Apply filters"}</button>
          </div>
          <p className="discovery-search-message" role="status" aria-live="polite">{searchMessage}</p>
          <p className="privacy-hint">Search only considers information that a person has chosen to share. Private or unanswered fields are not treated as incompatibilities.</p>
        </div>

        <div className="sidebar-bottom">
          <div className="prototype-label"><span /> Development environment</div>
        </div>
      </aside>

      <div className="main-column">
        <div className={"mobile-discovery-controls" + (mobilePanel ? " mobile-panel-open mobile-panel-" + mobilePanel : "")}>
          {mobilePanel === null ? (
            <>
              <button type="button" aria-label="Open pages" aria-expanded={false} onClick={() => setMobilePanel("pages")}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>
              </button>
              <span className="mobile-incluna-mark"><BrandMark /></span>
              <button type="button" aria-label="Open filters" aria-expanded={false} onClick={() => setMobilePanel("filters")}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10m-7 6h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
              </button>
            </>
          ) : (
            <div className="mobile-panel-heading">
              <strong>{mobilePanel === "pages" ? "Pages" : "Filters"}</strong>
              <button type="button" aria-label="Close panel" onClick={() => setMobilePanel(null)}>×</button>
            </div>
          )}
          {mobilePanel === "pages" && (
            <nav className="mobile-card-menu" aria-label="Pages">
              <Link href="/">◈ Discover</Link>
              <Link href="/recomendacoes">✧ Recommendations</Link>
              <Link href="/perfis-passados">↶ Passed profiles</Link>
              <Link href="/matches">♡ Matches</Link>
              <Link href="/curtidas-recebidas">↙ People Who Like You</Link>
              <Link href="/curtidas-enviadas">↗ Likes sent</Link>
              <Link href="/super-likes">★ Super Likes</Link>
              <Link href="/pessoas-bloqueadas">⊘ Blocked people</Link>
              <div className="mobile-card-menu-section-label">Quick access</div>
              <Link href="/apoie">♡ Support</Link>
              <Link href="/chat">✉ Messages</Link>
              <Link href="/perfil">♙ Profile</Link>
              <Link href="/configuracoes">⚙ Account Settings</Link>
            </nav>
          )}
        </div>
        <header className="topbar">
          <div className="breadcrumb"><Link href="/" className="breadcrumb-home">Incluna</Link> <span>/</span> Discover</div>
          <div className="topbar-right">
            <SuperLikesBalance />
            <div className="messages-nav-group">{unreadMessagesCount > 0 && <span className="messages-unread-badge" aria-label={`${unreadMessagesCount} unread messages`} aria-live="polite">{unreadMessagesCount > 99 ? "99+" : unreadMessagesCount}</span>}<Link className="messages-link" href="/chat" aria-label={unreadMessagesCount > 0 ? `Messages, ${unreadMessagesCount} unread` : "Messages"} title="Open chat">Messages <span aria-hidden="true">✉</span></Link></div>
            <DonationNavLink />
            <Link className="profile-link" href="/perfil">Profile <span>↗</span></Link>
            <Link className="settings-link" href="/configuracoes" aria-label="Settings" title="Settings">⚙</Link>
          </div>
        </header>

        <div className="content-area" id="descobrir">
          <section className="welcome-row">
            <div>
              <span className="eyebrow">A SPACE FOR REAL CONNECTIONS</span>
              <h2>Getting to know someone goes beyond first impressions.</h2>
              <p>Personality, interests, values, and lifestyle help tell a more complete story.</p>
            </div>
          </section>

          <section className="recommendations" id="recomendados">
            <div className="section-title">
              <div><span className="eyebrow">RECOMMENDATIONS</span><h3>Profiles with similar answers</h3></div>
            </div>
            {(() => {
              const ranked = rankRecommendationCandidates(viewerProfileData, profiles).slice(0, 3);
              if (!hasSearched) {
                return <div className="recommendation-empty"><span className="sparkle">✳</span><span>Apply filters to find profiles and organize recommendations based on comparable public information.</span></div>;
              }
              if (!ranked.length) {
                return <div className="recommendation-empty"><span className="sparkle">✧</span><span>There is not enough shared data to rank recommendations in this search. This does not mean incompatibility.</span></div>;
              }
              return (
                <>
                  <div className="recommendation-grid">
                    {ranked.map(({ profile, indicators, comparableCategories, comparableIndicators, similarity }) => {
                      const name = typeof profile.public_data.Name === "string" ? profile.public_data.Name : "Profile";
                      
                      const photoPath = photoPathsByProfile[profile.profile_id]?.[0];
                      const indicatorCounts = [
                        { id: "goals", label: "Goals", count: indicators.filter((item) => item.id.startsWith("basics.")).length },
                        { id: "signs", label: "Zodiac signs", count: indicators.filter((item) => item.id === "lifestyle.zodiac" || item.id === "lifestyle.chinese_zodiac").length },
                        { id: "personality", label: "Personality", count: indicators.filter((item) => item.id.startsWith("personality.")).length },
                      ].filter((group) => group.count > 0);
                      return (
                        <article className="recommendation-card" key={profile.profile_id}>
                          <ProfileActionMenu targetProfileId={profile.profile_id} ownProfileId={viewerProfileId} context="discovery" onComplete={(action) => { if (action === "block") removeProfileFromDiscovery(profile.profile_id); }} />
                          <Link className="recommendation-card-photo" href={"/perfil/" + profile.profile_id} aria-label={"View full profile of " + name}>
                            {photoPath ? <img src={"/api/discovery-photos?path=" + encodeURIComponent(photoPath)} alt="" loading="lazy" decoding="async" /> : <span>i</span>}
                            <span className="recommendation-card-overlay">{name}{profile.public_data.Age ? " · " + profile.public_data.Age : ""}</span>
                            {typeof profile.public_data.Distance === "string" && <span className="profile-distance-badge">{formatLocationDistance(profile.public_data.Distance)}</span>}
                          </Link>
                          <div className="recommendation-card-content">
                            <button type="button" onClick={() => {
                              const index = profiles.findIndex((item) => item.profile_id === profile.profile_id);
                              if (index < 0) return;
                              setProfileIndex(index);
                              setActivePhotoIndex(0);
                              document.getElementById("visualizador-perfis")?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }}>View in Discover</button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  <p className="recommendation-note">Ranking prioritizes overall similarity when at least two categories are available. Profiles with data in only one category remain visible but do not receive an overall score.</p>
                </>
              );
            })()}
          </section>

          <ProfileSwitcher ownProfileId={viewerProfileId} onRemoveProfile={removeProfileFromDiscovery} viewerIsDiscoverable={viewerIsDiscoverable} likedYou={likedYouProfileIds.includes(profiles[profileIndex]?.profile_id ?? -1)} profile={profiles[profileIndex] ?? null} previousProfile={profiles[profileIndex - 1] ?? null} nextProfile={profiles[profileIndex + 1] ?? null} profileCount={profiles.length} profileIndex={profileIndex} hasSearched={hasSearched} photoPaths={photoPathsByProfile[profiles[profileIndex]?.profile_id ?? -1] ?? []} previousPhotoPath={photoPathsByProfile[profiles[profileIndex - 1]?.profile_id ?? -1]?.[0] ?? null} nextPhotoPath={photoPathsByProfile[profiles[profileIndex + 1]?.profile_id ?? -1]?.[0] ?? null} activePhotoIndex={activePhotoIndex} isActing={isActing} canLike={viewerProfileId !== null} actionNotice={actionNotice} onChangeProfile={changeProfile} onChangePhoto={setActivePhotoIndex} onLike={() => void likeProfile()} onPass={passProfile} onSuperLike={() => void superLikeProfile()} onMessage={messageProfile} />
          <ProfileInformation profile={profiles[profileIndex] ?? null} viewerProfileData={viewerProfileData} />

          <div className="lower-sections">
            <InteractionSections viewerProfileId={viewerProfileId} />
          </div>

          <footer className="page-footer">
            <span>INCLUNA <i>·</i> CONNECTIONS WITH RESPECT AND FREEDOM</span>
            <span>Privacy comes first</span>
          </footer>
        </div>
      </div>
      {directMessageProfile && <DirectMessageModal
        profileId={directMessageProfile.profile_id}
        profileName={typeof directMessageProfile.public_data.Name === "string" && directMessageProfile.public_data.Name.trim() ? directMessageProfile.public_data.Name.trim() : "this person"}
        onClose={() => setDirectMessageProfile(null)}
        onSent={(kind) => { setDirectMessageProfile(null); setActionNotice(kind === "message" ? "Message sent to your Match." : "Message request sent. They can accept it to start a conversation."); }}
      />}
    </main>
  );
}
