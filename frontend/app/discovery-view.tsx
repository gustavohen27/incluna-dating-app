"use client";

/* eslint-disable @next/next/no-img-element -- Images are served directly from Supabase; keep delivery independent of Next.js image optimization. */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { PROFILE_GROUPS, type ProfileFieldDefinition } from "@/lib/profile-fields";
import { calculateSimilaritySummary, rankRecommendationCandidates } from "@/lib/compatibility";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";
import { DonationNavLink } from "@/app/components/donation-nav-link";
import { formatLocationDistance } from "@/lib/location-distance";

type DiscoveryProfile = { profile_id: number; public_data: Record<string, unknown> };
type DiscoveryPhoto = { profile_id: number; photo_path: string; photo_position: number };
const filterGroups = PROFILE_GROUPS.map((group) => {
  if ("subgroups" in group) return { title: group.title, groups: group.subgroups };
  if (group.title === "Basic") {
    return {
      title: group.title,
      groups: [
        { title: "Informações pessoais", fields: group.fields.filter((field) => field.id === "basics.age") },
        { title: "Relacionamentos", fields: group.fields.filter((field) => field.id.startsWith("basics.relationship") || field.id === "basics.looking_for") },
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
          <span className="discovery-selected-chip" key={option}>
            {optionLabels?.[option] ?? option}
            <button type="button" onClick={() => onToggle(option)} aria-label={"Remover " + (optionLabels?.[option] ?? option)}>×</button>
          </span>
        ))}
        <button
          type="button"
          className={"discovery-multi-select-trigger " + (selected.length ? "has-selection" : "is-empty")}
          aria-expanded={isOpen}
          aria-label={selected.length ? "Adicionar outra opção para " + label : "Selecionar " + label}
          onClick={() => setIsOpen((open) => !open)}
        >
          {!selected.length && <span className="discovery-multi-select-trigger-label">Selecionar...</span>}
          <span className="discovery-multi-select-trigger-icon" aria-hidden="true">+</span>
        </button>
      </div>
      {isOpen && (
        <div className="discovery-multi-select-menu">
          <label className="discovery-multi-select-search" htmlFor={searchId}>
            <span className="sr-only">Pesquisar opções de {label}</span>
            <input id={searchId} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Pesquisar opções..." autoComplete="off" />
          </label>
          <div className="discovery-multi-select-options" role="group" aria-label={"Opções de " + label}>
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
                  <span className="discovery-option-indicator" aria-hidden="true">{active ? "✓" : ""}</span>
                  {optionLabels?.[option] ?? option}
                </button>
              );
            })}
            {filteredOptions.length === 0 && <span className="discovery-multi-select-empty">Nenhuma opção encontrada.</span>}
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
      <div className="age-range-values"><span>{minValue || "18"} anos</span><span>{maxValue || "100"} anos</span></div>
      <div className="age-range-slider" style={{ "--age-range-left": left + "%", "--age-range-width": width + "%" } as React.CSSProperties}>
        <div className="age-range-track">
          <div className="age-range-selected" />
        </div>
        <input aria-label="Idade mínima" type="range" min={18} max={100} step={1} value={min} onChange={(event) => onChange("basics.age.min", String(Math.min(Number(event.target.value), max)))} />
        <input aria-label="Idade máxima" type="range" min={18} max={100} step={1} value={max} onChange={(event) => onChange("basics.age.max", String(Math.max(Number(event.target.value), min)))} />
      </div>
    </div>
  );
}

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><img src="/incluna-logo.svg" alt="" /></span>;
}

function ProfileSwitcher({ profile, previousProfile, nextProfile, profileCount, profileIndex, hasSearched, photoPaths, previousPhotoPath, nextPhotoPath, activePhotoIndex, isActing, canLike, actionNotice, likedYou, viewerIsDiscoverable, ownProfileId, onRemoveProfile, onChangeProfile, onChangePhoto, onLike, onPass }: { ownProfileId: number | null; onRemoveProfile: (profileId: number) => void; profile: DiscoveryProfile | null; previousProfile: DiscoveryProfile | null; nextProfile: DiscoveryProfile | null; profileCount: number; profileIndex: number; hasSearched: boolean; photoPaths: string[]; previousPhotoPath: string | null; nextPhotoPath: string | null; activePhotoIndex: number; isActing: boolean; canLike: boolean; actionNotice: string; likedYou: boolean; viewerIsDiscoverable: boolean | null; onChangeProfile: (direction: number) => void; onChangePhoto: (index: number) => void; onLike: () => void; onPass: () => void }) {
  const activePhoto = activePhotoIndex;
  const activePhotoPath = photoPaths[activePhoto] ?? null;
  const photoUrl = (path: string) => "/api/discovery-photos?path=" + encodeURIComponent(path);
  const publicName = typeof profile?.public_data.Name === "string" ? profile.public_data.Name : "Perfil sem nome público";
  const distanceLabel = typeof profile?.public_data.Distance === "string"
    ? formatLocationDistance(profile.public_data.Distance)
    : null;
  const profileDetails = [profile?.public_data.Age].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
  const previewLabel = (item: DiscoveryProfile | null) => {
    const name = typeof item?.public_data.Name === "string" ? item.public_data.Name : "Perfil";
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
    <section className="switcher-section" id="visualizador-perfis" aria-label="Visualizador de perfis recomendados">
      <div className="switcher-heading">
        <div>
          <span className="eyebrow">DESCUBRA COM CALMA</span>
          <h2>Uma pessoa de cada vez.</h2>
        </div>
        <span className="switcher-count">{profileCount ? (profileIndex + 1) + " / " + profileCount : "— / —"}</span>
      </div>

      <div className="profile-stage">
        {previewCard(previousProfile, previousPhotoPath, "left")}

        <button className="switch-arrow previous" type="button" onClick={() => onChangeProfile(-1)} disabled={profileCount < 2 || profileIndex === 0 || isActing} aria-label="Voltar ao perfil anterior">
          <span>‹</span>
        </button>

        <div className="main-profile-frame">
          {profile && <ProfileActionMenu targetProfileId={profile.profile_id} ownProfileId={ownProfileId} context="discovery" disabled={isActing} onComplete={(action) => { if (action === "block") onRemoveProfile(profile.profile_id); }} />}
          <div className="main-photo">
            {profile && <Link className="main-photo-profile-link" href={"/perfil/" + profile.profile_id} aria-label={"Visualizar perfil de " + publicName} />}
            {activePhotoPath ? <img className="discovery-main-photo-image" src={photoUrl(activePhotoPath)} alt={"Foto " + (activePhoto + 1) + " de " + publicName} fetchPriority="high" decoding="async" /> : <div className="photo-placeholder-mark">i</div>}
            {likedYou && <span className="discovery-liked-you-tag">♡ Esta pessoa curtiu você</span>}
            {distanceLabel && <span className="profile-distance-badge">{distanceLabel}</span>}
            <div className="photo-caption">
              <span className="photo-eyebrow">SEU PRÓXIMO ENCONTRO</span>
              <strong>{profile ? publicName : hasSearched ? "Nenhum perfil disponível" : "Aguardando busca"} <span>{profileDetails}</span></strong>
            </div>
            <span className="photo-status">{profile ? "Informações públicas do perfil" : hasSearched ? "Nenhum perfil encontrado com estes filtros" : "Aplique os filtros para iniciar a busca"}</span>
          </div>
          <div className="photo-thumbnails" aria-label="Outras fotos do perfil">
            {Array.from({ length: 5 }, (_, index) => {
              const path = photoPaths[index];
              return (
                <button
                  className={`thumbnail-slot ${activePhoto === index ? "selected" : ""} ${path ? "" : "is-empty"}`}
                  key={index}
                  type="button"
                  onClick={() => path && onChangePhoto(index)}
                  disabled={!path}
                  aria-label={path ? `Exibir foto ${index + 1}` : `Foto ${index + 1} indisponível`}
                  aria-pressed={activePhoto === index}
                >
                  {path ? <img src={photoUrl(path)} alt="" loading="lazy" decoding="async" /> : <span aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          <div className="profile-card-actions" aria-label="Ações do perfil">
            <button className="profile-action-pass" type="button" onClick={onPass} disabled={!profile || isActing} aria-label="Passar este perfil">
              <span aria-hidden="true">×</span> Passar
            </button>
            <button className="profile-action-like" type="button" onClick={onLike} disabled={!profile || !canLike || isActing} aria-label="Curtir este perfil">
              <span aria-hidden="true">♡</span> Curtir
            </button>
          </div>
        </div>

        <button className="switch-arrow next" type="button" onClick={() => onChangeProfile(1)} disabled={profileCount < 2 || profileIndex >= profileCount - 1 || isActing} aria-label="Ir para o próximo perfil">
          <span>›</span>
        </button>

        {previewCard(nextProfile, nextPhotoPath, "right")}
      </div>

      {viewerIsDiscoverable === false && <p className="profile-visibility-warning" role="status">Seu perfil não está público. Você pode curtir outras pessoas, mas elas não verão sua curtida em “Curtiram você” enquanto seu perfil permanecer privado.</p>}
      {actionNotice && <p className="profile-action-notice" role="status" aria-live="polite">{actionNotice}</p>}
      <p className="switcher-hint">Use as setas para navegar ou os botões do cartão para curtir ou passar. Os perfis vizinhos ficam desfocados até serem selecionados.</p>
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
    { id: "goals", label: "Objetivos", description: "O que cada pessoa procura", score: similaritySummary.categories.find((item) => item.id === "goals")?.score ?? null, indicators: matchCategories.filter((item) => item.id.startsWith("basics.")) },
    { id: "signs", label: "Signos", description: "Semelhança entre classificações astrológicas", score: similaritySummary.categories.find((item) => item.id === "signs")?.score ?? null, indicators: matchCategories.filter((item) => item.id === "lifestyle.zodiac" || item.id === "lifestyle.chinese_zodiac") },
    { id: "personality", label: "Personalidade", description: "Semelhança entre sistemas tipológicos", score: similaritySummary.categories.find((item) => item.id === "personality")?.score ?? null, indicators: matchCategories.filter((item) => item.id.startsWith("personality.")) },
  ].filter((group) => group.score !== null && group.indicators.length > 0);

  return (
    <section className="profile-information">
      <div className="profile-information-heading">
        <div className="profile-information-heading-main">
          <div>
            <span className="eyebrow">ALÉM DA PRIMEIRA IMPRESSÃO</span>
            <h2>Conheça melhor</h2>
          </div>
          {profile && (
            <Link className="profile-information-open-link" href={"/perfil/" + profile.profile_id} aria-label="Ver perfil completo" title="Ver perfil completo">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h6v6M19 5l-9 9"/><path d="M18 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>
            </Link>
          )}
        </div>
        <span className="private-note">Informações compartilhadas pela pessoa</span>
      </div>
      <div className="match-overview" aria-label="Categorias de semelhança">
        <div className="match-overview-heading">
          <strong>Semelhança entre respostas</strong>
          <span>Medida descritiva, não previsão de relacionamento</span>
        </div>
        <div className="match-overall-score">
          <div><span>Semelhança geral</span><strong>{similaritySummary.overallScore === null ? "—" : similaritySummary.overallScore + "%"}</strong></div>
          <p>{similaritySummary.overallScore === null ? (similaritySummary.availableCategoryCount === 1 ? "Há dados em apenas 1 das 3 categorias. São necessários pelo menos 2 grupos para calcular a medição geral." : "Ainda não há respostas públicas em comum suficientes para calcular a medição geral.") : "Calculada com pesos iguais entre " + similaritySummary.availableCategoryCount + " de 3 categorias disponíveis."}</p>
        </div>
        {compatibilityGroups.length ? compatibilityGroups.map((group) => (
          <details className="match-category" key={group.id}>
            <summary>
              <span className="match-category-copy"><strong>{group.label}</strong><small>{group.description}</small></span>
              <span className="match-category-count">{group.indicators.length} {group.indicators.length === 1 ? "comparação" : "comparações"}</span>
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
        )) : <p className="match-no-data">Nenhuma resposta pública em comum para comparar.</p>}

        <p className="match-disclaimer">As três categorias têm o mesmo peso. Dentro de Personalidade, sistemas relacionados são agrupados para reduzir contagem duplicada. Respostas ausentes ou privadas são ignoradas; signos são apenas uma referência recreativa. Semelhança não significa atração nem prevê a qualidade de uma relação.</p>
      </div>
      {profile && visibleGroups.length > 0 ? (
        <div className="information-public-categories">
          {visibleGroups.map((group, index) => (
            <details className="information-public-category" key={group.title} open={index === 0}>
              <summary>
                <strong>{group.title}</strong>
                <span>{group.fields.length} {group.fields.length === 1 ? "tipo" : "tipos"}</span>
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
            <strong>{profile ? "A pessoa ainda não compartilhou outros detalhes." : "As informações do perfil aparecem aqui."}</strong>
            <p>Personalidade, interesses, valores e estilo de vida — somente os dados que a pessoa escolher tornar públicos.</p>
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

function InteractionCarousel({ items, kind, photos, busyProfileId, ownProfileId, onLikeBack, onPass, onActionComplete }: {
  items: InteractionProfile[];
  kind: "incoming" | "match" | "sent";
  photos: Record<number, string>;
  busyProfileId: number | null;
  ownProfileId: number | null;
  onActionComplete: (profile: InteractionProfile, action: "unmatch" | "cancel-like" | "block" | "report") => void;
  onLikeBack: (profile: InteractionProfile) => void;
  onPass: (profile: InteractionProfile) => void;
}) {
  const [page, setPage] = useState(0);
  const pageSize = 3;
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  useEffect(() => { setPage((current) => Math.min(current, pageCount - 1)); }, [pageCount]);
  const visible = items.slice(page * pageSize, page * pageSize + pageSize);
  return (
    <div className="interaction-carousel">
      <button className="interaction-carousel-arrow" type="button" aria-label="Perfis anteriores" onClick={() => setPage((current) => Math.max(0, current - 1))} disabled={page === 0}>‹</button>
      <div className="interaction-profile-grid">
        {visible.map((item) => {
          const name = typeof item.public_data.Name === "string" ? item.public_data.Name : "Perfil";
          const details = [item.public_data.Age].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
          const photoPath = photos[item.profile_id];
          return (
            <article className="interaction-profile-card" key={item.profile_id}>
              <ProfileActionMenu targetProfileId={item.profile_id} ownProfileId={ownProfileId} context={kind === "match" ? "match" : kind === "sent" ? "sent-like" : "incoming"} disabled={busyProfileId !== null} onComplete={(action) => onActionComplete(item, action)} />
              <Link className="profile-card-click-overlay" href={"/perfil/" + item.profile_id} aria-label={"Visualizar perfil de " + name} />
              <div className="interaction-profile-photo">
                {photoPath ? <img src={"/api/discovery-photos?path=" + encodeURIComponent(photoPath)} alt="" loading="lazy" decoding="async" /> : <span className="recommendation-card-placeholder">i</span>}
                <span className="interaction-profile-tag">{kind === "match" ? "Match" : kind === "sent" ? "Curtida enviada" : "Curtiu você"}</span>
              </div>
              <div className="interaction-profile-body">
                <div><strong>{name}</strong><span>{details || "Informações públicas limitadas"}</span></div>
                {kind === "incoming" ? <div className="interaction-incoming-actions"><button type="button" onClick={() => onLikeBack(item)} disabled={busyProfileId !== null}>{busyProfileId === item.profile_id ? "Enviando..." : "Curtir de volta"}</button><button type="button" onClick={() => onPass(item)} disabled={busyProfileId !== null}>Passar</button></div> : <span className="interaction-match-confirmed">{kind === "match" ? "Interesse mútuo" : "Você curtiu este perfil"}</span>}
              </div>
            </article>
          );
        })}
      </div>
      <button className="interaction-carousel-arrow" type="button" aria-label="Próximos perfis" onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))} disabled={page >= pageCount - 1}>›</button>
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
        setLoadError("Não foi possível carregar suas conexões agora. Tente atualizar.");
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
      setLoadError("Não foi possível passar este perfil. Tente novamente.");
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
      setLoadError("Não foi possível enviar a curtida. Tente novamente.");
      setBusyProfileId(null);
    }
  }

  const refreshButton = <button className="interaction-refresh-icon" type="button" onClick={() => void loadInteractions(true)} disabled={loading || busyProfileId !== null} aria-label="Atualizar conexões" title="Atualizar conexões"><span aria-hidden="true">⟳</span></button>;
  return (
    <div className="interaction-sections">
      <section className="strip-section" id="matches">
        <div className="strip-heading"><div><h3>Matches</h3><p>Conexões com interesse mútuo</p></div>{refreshButton}</div>
        {loading ? <div className="empty-strip">Carregando seus Matches...</div> : matches.length ? <InteractionCarousel items={matches} kind="match" photos={photos} busyProfileId={busyProfileId} ownProfileId={viewerProfileId} onLikeBack={likeBack} onPass={passIncoming} onActionComplete={handleProfileAction} /> : <div className="empty-strip"><span className="empty-avatar">♡</span><span>Seus Matches aparecerão aqui quando houver curtidas mútuas.</span></div>}
      </section>
      <section className="strip-section" id="curtidas-enviadas">
        <div className="strip-heading"><div><h3>Curtidas enviadas</h3><p>Perfis que você curtiu e ainda não deram Match</p></div>{refreshButton}</div>
        {loading ? <div className="empty-strip">Carregando curtidas enviadas...</div> : sentLikes.length ? <InteractionCarousel items={sentLikes} kind="sent" photos={photos} busyProfileId={busyProfileId} ownProfileId={viewerProfileId} onLikeBack={likeBack} onPass={passIncoming} onActionComplete={handleProfileAction} /> : <div className="empty-strip"><span className="empty-avatar">♡</span><span>Os perfis que você curtir aparecerão aqui até que haja um Match.</span></div>}
      </section>
      <section className="strip-section" id="curtidas">
        <div className="strip-heading"><div><h3>Curtiram você</h3><p>Pessoas que demonstraram interesse</p></div>{refreshButton}</div>
        {loadError && <p className="interaction-error" role="alert">{loadError}</p>}
        {loading ? <div className="empty-strip">Carregando curtidas...</div> : incomingLikes.length ? <InteractionCarousel items={incomingLikes} kind="incoming" photos={photos} busyProfileId={busyProfileId} ownProfileId={viewerProfileId} onLikeBack={likeBack} onPass={passIncoming} onActionComplete={handleProfileAction} /> : <div className="empty-strip"><span className="empty-avatar">✧</span><span>Quando alguém curtir seu perfil, aparecerá aqui.</span></div>}
      </section>
      {matchCelebration && <div className="match-celebration" role="status" aria-live="assertive"><span>Match!</span></div>}
    </div>
  );
}

export default function HomePage() {
  const [filtersOpen, setFiltersOpen] = useState(true);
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
  const [searchMessage, setSearchMessage] = useState("Defina suas preferências e aplique os filtros para buscar perfis públicos.");
  const [isActing, setIsActing] = useState(false);
  const [actionNotice, setActionNotice] = useState("");
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const searchInFlight = useRef(false);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadOwnProfile() {
      try {
        const supabase = createClient();
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) return;
        const { data, error } = await supabase.from("people").select("id, data, is_discoverable").eq("user_id", user.id).maybeSingle();
        if (error) throw error;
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
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | null = null;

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

    void refreshUnreadCount();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refreshUnreadCount();
    };
    window.addEventListener("focus", refreshUnreadCount);
    document.addEventListener("visibilitychange", onVisibilityChange);
    // Keep the badge fresh even if a Realtime notification is missed.
    const fallbackTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshUnreadCount();
    }, 10000);

    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (!active || !data.session?.access_token) return;
      await supabase.realtime.setAuth(data.session.access_token);
      if (!active) return;
      channel = supabase
        .channel("inbox:" + viewerProfileId, { config: { private: true } })
        .on("broadcast", { event: "message" }, () => { void refreshUnreadCount(); })
        .on("broadcast", { event: "conversation_started" }, () => { void refreshUnreadCount(); })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            void refreshUnreadCount();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            console.warn("Unread message Realtime channel status:", status);
          }
        });
    })().catch((error) => {
      console.error("Could not subscribe to unread message notifications", error);
    });

    return () => {
      active = false;
      window.clearInterval(fallbackTimer);
      window.removeEventListener("focus", refreshUnreadCount);
      document.removeEventListener("visibilitychange", onVisibilityChange);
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
    if (nextProfiles.length === 0) setSearchMessage("Você já avaliou todos os perfis desta busca. Aplique os filtros novamente para atualizar.");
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
      setActionNotice("Perfil movido para Perfis passados.");
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      animateRemoveCurrentProfile(profile.profile_id);
    } catch (error) {
      console.error("Could not save profile pass", error);
      setActionNotice("Não foi possível registrar o desinteresse. Tente novamente.");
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
        setActionNotice("Curtida enviada. Não foi possível confirmar um Match agora.");
      } else if (reciprocalLike) {
        setActionNotice("É um Match! Vocês curtiram um ao outro.");
      } else {
        setActionNotice(existingLike ? "Você já havia curtido este perfil." : "Curtida enviada.");
      }
      animateRemoveCurrentProfile(profile.profile_id);
    } catch (error) {
      console.error("Could not like discovery profile", error);
      setActionNotice("Não foi possível enviar a curtida. Tente novamente.");
    } finally {
      setIsActing(false);
    }
  }

  async function searchProfiles(nextValues = filterValues) {
    if (isActing || searchInFlight.current) return;
    searchInFlight.current = true;
    setIsSearching(true);
    setSearchMessage("Buscando perfis...");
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
      setSearchMessage(results.length ? results.length + " perfil(is) encontrado(s) com informações públicas compatíveis." : "Nenhum perfil público encontrado com esses critérios. Tente ampliar seus filtros.");
    } catch (error) {
      console.error("Discovery search failed", error);
      const message = error instanceof Error ? error.message : String(error);
      setSearchMessage(message.includes("Set your location")
        ? "Configure sua localização no perfil antes de filtrar por distância."
        : "Não foi possível realizar a busca agora. Tente novamente.");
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
    <main className="app-shell">
      <aside
        className={"sidebar " + (filtersOpen ? "" : "is-collapsed") + (sidebarScrolling ? " is-scrolling" : "")}
        onScroll={handleSidebarScroll}
      >
        <a className="brand" href="#" aria-label="Incluna início">
          <BrandMark />
          <span>Incluna</span>
        </a>
        <button className="sidebar-toggle" type="button" onClick={() => setFiltersOpen((open) => !open)} aria-label={filtersOpen ? "Recolher filtros" : "Expandir filtros"} aria-expanded={filtersOpen} title={filtersOpen ? "Recolher filtros" : "Expandir filtros"}><span aria-hidden="true">{filtersOpen ? "←" : "→"}</span></button>

        <div className="sidebar-intro">
          <span className="eyebrow">ENCONTRE SUA SINTONIA</span>
          <h1>Conexões que fazem sentido.</h1>
          <p>Mais afinidade. Menos julgamentos.</p>
        </div>

        <nav className="main-nav" aria-label="Navegação principal">
          <a className="nav-link active" href="#descobrir" aria-current="page"><span>◈</span> Descobrir</a>
          <Link className="nav-link" href="/recomendacoes"><span>✧</span> Recomendações</Link>
          <Link className="nav-link" href="/perfis-passados"><span>↶</span> Perfis passados</Link>
          <Link className="nav-link" href="/matches"><span>♡</span> Matches</Link>
          <Link className="nav-link" href="/curtidas-recebidas"><span>↙</span> Curtiram você</Link>
          <Link className="nav-link" href="/curtidas-enviadas"><span>↗</span> Curtidas enviadas</Link>
          <Link className="nav-link" href="/pessoas-bloqueadas"><span>⊘</span> Pessoas bloqueadas</Link>
        </nav>

        <div className="filter-panel" id="configuracoes">
          <div className="filter-heading">
            <div>
              <span className="eyebrow">SUA BUSCA</span>
              <h2>Preferências</h2>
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
            <summary><span>Distância</span><span className="filter-chevron" aria-hidden="true" /></summary>
            <div className="filter-subgroups">
              <div className="discovery-filter-control">
                <label htmlFor="filter-basics-distance">Distância máxima</label>
                <small className="discovery-distance-hint">Ao limitar a distância, os perfis serão exibidos do mais próximo ao mais distante.</small>
                <select
                  id="filter-basics-distance"
                  value={getTextFilterValue("basics.distance_km")}
                  onChange={(event) => updateFilter("basics.distance_km", event.target.value)}
                >
                  <option value="">Qualquer distância</option>
                  <option value="10">Até 10 km</option>
                  <option value="25">Até 25 km</option>
                  <option value="50">Até 50 km</option>
                  <option value="100">Até 100 km</option>
                  <option value="250">Até 250 km</option>
                  <option value="500">Até 500 km</option>
                </select>
              </div>
            </div>
          </details>
          <div className="discovery-filter-actions">
            <button type="button" onClick={() => { setFilterValues({}); void searchProfiles({}); }} disabled={isSearching || isActing}>Limpar filtros</button>
            <button type="button" className="apply-discovery-filters" onClick={() => void searchProfiles()} disabled={isSearching || isActing}>{isSearching ? "Buscando..." : "Aplicar filtros"}</button>
          </div>
          <p className="discovery-search-message" role="status" aria-live="polite">{searchMessage}</p>
          <p className="privacy-hint">A busca considera somente informações que a pessoa escolheu compartilhar. Campos privados ou não preenchidos não são usados como incompatibilidade.</p>
        </div>

        <div className="sidebar-bottom">
          <div className="prototype-label"><span /> Ambiente de desenvolvimento</div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="breadcrumb"><Link href="/" className="breadcrumb-home">Incluna</Link> <span>/</span> Descobrir</div>
          <div className="topbar-right">
            <DonationNavLink />
            <div className="messages-nav-group"><span className="messages-unread-slot" aria-live="polite">{unreadMessagesCount > 0 && <span className="messages-unread-badge" aria-label={`${unreadMessagesCount} mensagens não lidas`}>{unreadMessagesCount > 99 ? "99+" : unreadMessagesCount}</span>}</span><Link className="messages-link" href="/chat" aria-label={unreadMessagesCount > 0 ? `Mensagens, ${unreadMessagesCount} não lidas` : "Mensagens"} title="Abrir chat">Mensagens <span aria-hidden="true">✉</span></Link></div>
            <Link className="profile-link" href="/perfil">Perfil <span>↗</span></Link>
            <Link className="settings-link" href="/configuracoes" aria-label="Configurações" title="Configurações">⚙</Link>
          </div>
        </header>

        <div className="content-area" id="descobrir">
          <section className="welcome-row">
            <div>
              <span className="eyebrow">UM ESPAÇO PARA CONEXÕES REAIS</span>
              <h2>Conhecer alguém vai além da primeira impressão.</h2>
              <p>Personalidade, interesses, valores e estilo de vida ajudam a contar uma história mais completa.</p>
            </div>
          </section>

          <section className="recommendations" id="recomendados">
            <div className="section-title">
              <div><span className="eyebrow">RECOMENDAÇÕES</span><h3>Perfis com respostas parecidas</h3></div>
            </div>
            {(() => {
              const ranked = rankRecommendationCandidates(viewerProfileData, profiles).slice(0, 3);
              if (!hasSearched) {
                return <div className="recommendation-empty"><span className="sparkle">✳</span><span>Aplique os filtros para encontrar perfis e organizar recomendações com base nas informações públicas comparáveis.</span></div>;
              }
              if (!ranked.length) {
                return <div className="recommendation-empty"><span className="sparkle">✧</span><span>Não há dados compartilhados suficientes para ordenar recomendações nesta busca. Isso não significa incompatibilidade.</span></div>;
              }
              return (
                <>
                  <div className="recommendation-grid">
                    {ranked.map(({ profile, indicators, comparableCategories, comparableIndicators, similarity }) => {
                      const name = typeof profile.public_data.Name === "string" ? profile.public_data.Name : "Perfil";
                      
                      const photoPath = photoPathsByProfile[profile.profile_id]?.[0];
                      const indicatorCounts = [
                        { id: "goals", label: "Objetivos", count: indicators.filter((item) => item.id.startsWith("basics.")).length },
                        { id: "signs", label: "Signos", count: indicators.filter((item) => item.id === "lifestyle.zodiac" || item.id === "lifestyle.chinese_zodiac").length },
                        { id: "personality", label: "Personalidade", count: indicators.filter((item) => item.id.startsWith("personality.")).length },
                      ].filter((group) => group.count > 0);
                      return (
                        <article className="recommendation-card" key={profile.profile_id}>
                          <ProfileActionMenu targetProfileId={profile.profile_id} ownProfileId={viewerProfileId} context="discovery" onComplete={(action) => { if (action === "block") removeProfileFromDiscovery(profile.profile_id); }} />
                          <Link className="recommendation-card-photo" href={"/perfil/" + profile.profile_id} aria-label={"Ver perfil completo de " + name}>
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
                            }}>Ver na descoberta</button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  <p className="recommendation-note">A ordenação prioriza a semelhança geral quando pelo menos duas categorias estão disponíveis. Perfis com dados em apenas uma categoria continuam visíveis, mas não recebem uma nota geral.</p>
                </>
              );
            })()}
          </section>

          <ProfileSwitcher ownProfileId={viewerProfileId} onRemoveProfile={removeProfileFromDiscovery} viewerIsDiscoverable={viewerIsDiscoverable} likedYou={likedYouProfileIds.includes(profiles[profileIndex]?.profile_id ?? -1)} profile={profiles[profileIndex] ?? null} previousProfile={profiles[profileIndex - 1] ?? null} nextProfile={profiles[profileIndex + 1] ?? null} profileCount={profiles.length} profileIndex={profileIndex} hasSearched={hasSearched} photoPaths={photoPathsByProfile[profiles[profileIndex]?.profile_id ?? -1] ?? []} previousPhotoPath={photoPathsByProfile[profiles[profileIndex - 1]?.profile_id ?? -1]?.[0] ?? null} nextPhotoPath={photoPathsByProfile[profiles[profileIndex + 1]?.profile_id ?? -1]?.[0] ?? null} activePhotoIndex={activePhotoIndex} isActing={isActing} canLike={viewerProfileId !== null} actionNotice={actionNotice} onChangeProfile={changeProfile} onChangePhoto={setActivePhotoIndex} onLike={() => void likeProfile()} onPass={passProfile} />
          <ProfileInformation profile={profiles[profileIndex] ?? null} viewerProfileData={viewerProfileData} />

          <div className="lower-sections">
            <InteractionSections viewerProfileId={viewerProfileId} />
          </div>

          <footer className="page-footer">
            <span>INCLUNA <i>·</i> CONEXÕES COM RESPEITO E LIBERDADE</span>
            <span>Privacidade em primeiro lugar</span>
          </footer>
        </div>
      </div>
    </main>
  );
}
