"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { PROFILE_GROUPS, type ProfileFieldDefinition } from "@/lib/profile-fields";
import { calculateCompatibilityIndicators } from "@/lib/compatibility";

type DiscoveryProfile = { profile_id: number; public_data: Record<string, unknown> };
type DiscoveryPhoto = { profile_id: number; photo_path: string; photo_position: number };
type CardMotion = "next" | "previous" | "settling-next" | "settling-previous" | null;

const filterGroups = PROFILE_GROUPS.map((group) => {
  if ("subgroups" in group) return { title: group.title, groups: group.subgroups };
  if (group.title === "Basic") {
    return {
      title: group.title,
      groups: [
        { title: "Informações pessoais", fields: group.fields.filter((field) => field.id === "basics.age" || field.id === "basics.city") },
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
    if (fieldId.startsWith("basics.age.")) continue;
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
}: {
  label: string;
  options: readonly string[];
  selected: string[];
  onToggle: (option: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const searchId = "multi-filter-search-" + label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const filteredOptions = options.filter((option) => option.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className={"discovery-multi-select " + (isOpen ? "open" : "")}>
      <div className="discovery-multi-select-box">
        {selected.map((option) => (
          <span className="discovery-selected-chip" key={option}>
            {option}
            <button type="button" onClick={() => onToggle(option)} aria-label={"Remover " + option}>×</button>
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
                  {option}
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

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true">i</span>;
}

function ProfileSwitcher({ profile, previousProfile, nextProfile, profileCount, profileIndex, hasSearched, photoPaths, previousPhotoPath, nextPhotoPath, activePhotoIndex, cardMotion, isActing, canLike, actionNotice, onChangeProfile, onChangePhoto, onLike, onPass }: { profile: DiscoveryProfile | null; previousProfile: DiscoveryProfile | null; nextProfile: DiscoveryProfile | null; profileCount: number; profileIndex: number; hasSearched: boolean; photoPaths: string[]; previousPhotoPath: string | null; nextPhotoPath: string | null; activePhotoIndex: number; cardMotion: CardMotion; isActing: boolean; canLike: boolean; actionNotice: string; onChangeProfile: (direction: number) => void; onChangePhoto: (index: number) => void; onLike: () => void; onPass: () => void }) {
  const activePhoto = activePhotoIndex;
  const activePhotoPath = photoPaths[activePhoto] ?? null;
  const photoUrl = (path: string) => "/api/discovery-photos?path=" + encodeURIComponent(path);
  const publicName = typeof profile?.public_data.Name === "string" ? profile.public_data.Name : "Perfil sem nome público";
  const profileDetails = [profile?.public_data.Age, profile?.public_data.City].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
  const previewLabel = (item: DiscoveryProfile | null) => {
    const name = typeof item?.public_data.Name === "string" ? item.public_data.Name : "Perfil";
    const details = [item?.public_data.Age, item?.public_data.City].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
    return details ? name + " · " + details : name;
  };
  const previewCard = (item: DiscoveryProfile | null, imagePath: string | null, side: "left" | "right") => item ? (
    <div className={"neighbor-card neighbor-" + side} aria-hidden="true">
      {imagePath ? <img className="neighbor-card-image" src={photoUrl(imagePath)} alt="" /> : <div className="neighbor-photo"><span>i</span></div>}
      <div className="neighbor-card-caption"><strong>{previewLabel(item)}</strong></div>
    </div>
  ) : null;

  return (
    <section className="switcher-section" aria-label="Visualizador de perfis recomendados">
      <div className="switcher-heading">
        <div>
          <span className="eyebrow">DESCUBRA COM CALMA</span>
          <h2>Uma pessoa de cada vez.</h2>
        </div>
        <span className="switcher-count">{profileCount ? (profileIndex + 1) + " / " + profileCount : "— / —"}</span>
      </div>

      <div className={"profile-stage" + (cardMotion ? " carousel-moving-" + cardMotion : "")}>
        {previewCard(previousProfile, previousPhotoPath, "left")}

        <button className="switch-arrow previous" type="button" onClick={() => onChangeProfile(-1)} disabled={profileCount < 2 || profileIndex === 0 || isActing || cardMotion !== null} aria-label="Voltar ao perfil anterior">
          <span>‹</span>
        </button>

        <div className="main-profile-frame">
          <div className="main-photo">
            {activePhotoPath ? <img className="discovery-main-photo-image" src={photoUrl(activePhotoPath)} alt={"Foto " + (activePhoto + 1) + " de " + publicName} /> : <div className="photo-placeholder-mark">i</div>}
            <div className="photo-caption">
              <span className="photo-eyebrow">SEU PRÓXIMO ENCONTRO</span>
              <strong>{profile ? publicName : hasSearched ? "Nenhum perfil disponível" : "Aguardando busca"} <span>{profileDetails}</span></strong>
            </div>
            <span className="photo-status">{profile ? "Informações públicas do perfil" : hasSearched ? "Nenhum perfil encontrado com estes filtros" : "Aplique os filtros para iniciar a busca"}</span>
          </div>
          <div className="photo-thumbnails" aria-label="Outras fotos do perfil">
            {photoPaths.slice(0, 5).map((path, index) => (
              <button
                className={`thumbnail-slot ${activePhoto === index ? "selected" : ""}`}
                key={path}
                type="button"
                onClick={() => onChangePhoto(index)}
                aria-label={`Exibir foto ${index + 1}`}
                aria-pressed={activePhoto === index}
              >
                <img src={photoUrl(path)} alt="" />
              </button>
            ))}
          </div>
          <div className="profile-card-actions" aria-label="Ações do perfil">
            <button className="profile-action-pass" type="button" onClick={onPass} disabled={!profile || isActing || cardMotion !== null} aria-label="Passar este perfil">
              <span aria-hidden="true">×</span> Passar
            </button>
            <button className="profile-action-like" type="button" onClick={onLike} disabled={!profile || !canLike || isActing || cardMotion !== null} aria-label="Curtir este perfil">
              <span aria-hidden="true">♡</span> Curtir
            </button>
          </div>
        </div>

        <button className="switch-arrow next" type="button" onClick={() => onChangeProfile(1)} disabled={profileCount < 2 || profileIndex >= profileCount - 1 || isActing || cardMotion !== null} aria-label="Ir para o próximo perfil">
          <span>›</span>
        </button>

        {previewCard(nextProfile, nextPhotoPath, "right")}
      </div>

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
  const matchCategories = calculateCompatibilityIndicators(viewerProfileData, profile?.public_data ?? null);

  return (
    <section className="profile-information">
      <div className="profile-information-heading">
        <div>
          <span className="eyebrow">ALÉM DA PRIMEIRA IMPRESSÃO</span>
          <h2>Conheça melhor</h2>
        </div>
        <span className="private-note">Informações compartilhadas pela pessoa</span>
      </div>
      <div className="match-overview" aria-label="Categorias de compatibilidade">
        <div className="match-overview-heading">
          <strong>Indicadores de afinidade</strong>
          <span>Comparações descritivas, não previsões</span>
        </div>
        {matchCategories.map((category) => (
          <div className="match-row" key={category.id}>
            <div className="match-row-copy">
              <strong>{category.label}</strong>
              <small>{category.detail}</small>
              <small className="match-coverage">{category.coverage}</small>
            </div>
            <div className="match-row-meter" {...(category.score === null ? {} : { role: "progressbar", "aria-label": category.label + ": " + category.score + "%", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": category.score })}>
              <span style={{ width: category.score === null ? "0%" : category.score + "%" }} />
            </div>
            <span className="match-row-value">{category.score === null ? "—" : category.score + "%"}</span>
          </div>
        ))}
        {(() => {
          const available = matchCategories.filter((category) => category.score !== null);
          const total = available.reduce((sum, category) => sum + (category.score ?? 0), 0);
          const colors: Record<string, string> = { personality: "#a58bc5", lifestyle: "#c58da5", goals: "#8eb6a5", values: "#d6b879" };
          let cursor = 0;
          const gradient = total > 0
            ? available.map((category) => {
                const start = cursor;
                cursor += ((category.score ?? 0) / total) * 100;
                return `${colors[category.id] ?? "#928a9d"} ${start}% ${cursor}%`;
              }).join(", ")
            : " #393342 0% 100%";
          return (
            <div className="match-pie-section" aria-label="Distribuição visual dos indicadores disponíveis">
              <div className="match-pie-heading">
                <strong>Visão conjunta dos indicadores</strong>
                <span>Somente categorias com dados suficientes</span>
              </div>
              {available.length > 0 ? (
                <div className="match-pie-content">
                  <div className="match-pie" style={{ background: `conic-gradient(${gradient})` }} role="img" aria-label={available.map((category) => category.label + ": " + category.score + "%").join(", ")}>
                    <span>Indicadores</span>
                  </div>
                  <ul className="match-pie-legend">
                    {matchCategories.map((category) => (
                      <li key={category.id}>
                        <span className="match-pie-dot" style={{ background: category.score === null ? "#625b6d" : colors[category.id] ?? "#928a9d" }} />
                        <span>{category.label}</span>
                        <strong>{category.score === null ? "—" : category.score + "%"}</strong>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="match-pie-empty">O gráfico aparecerá quando houver respostas compartilhadas suficientes para comparar.</p>
              )}
              <p className="match-pie-note">As fatias mostram a proporção relativa entre as pontuações disponíveis — não são partes de um total de compatibilidade. As porcentagens reais continuam nas barras acima; não calculamos uma nota geral.</p>
            </div>
          );
        })()}
        <p className="match-disclaimer">Cada indicador usa somente respostas que você informou e campos que a outra pessoa tornou públicos. Dados ausentes ou privados são ignorados. Semelhança não significa atração nem prevê a qualidade de uma relação; não existe pontuação geral.</p>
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
                    <strong>{String(profile.public_data[field.key])}</strong>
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

function InteractionCarousel({ items, kind, photos, busyProfileId, onLikeBack }: {
  items: InteractionProfile[];
  kind: "incoming" | "match";
  photos: Record<number, string>;
  busyProfileId: number | null;
  onLikeBack: (profile: InteractionProfile) => void;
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
          const details = [item.public_data.Age, item.public_data.City].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
          const photoPath = photos[item.profile_id];
          return (
            <article className="interaction-profile-card" key={item.profile_id}>
              <div className="interaction-profile-photo">
                {photoPath ? <img src={"/api/discovery-photos?path=" + encodeURIComponent(photoPath)} alt="" /> : <span>i</span>}
                <span className="interaction-profile-tag">{kind === "match" ? "Match" : "Curtiu você"}</span>
              </div>
              <div className="interaction-profile-body">
                <div><strong>{name}</strong><span>{details || "Informações públicas limitadas"}</span></div>
                {kind === "incoming" ? <button type="button" onClick={() => onLikeBack(item)} disabled={busyProfileId !== null}>{busyProfileId === item.profile_id ? "Enviando..." : "Curtir de volta"}</button> : <span className="interaction-match-confirmed">Interesse mútuo</span>}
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
  const [photos, setPhotos] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyProfileId, setBusyProfileId] = useState<number | null>(null);
  const [loadError, setLoadError] = useState("");
  const [matchCelebration, setMatchCelebration] = useState(false);
  const loadInFlight = useRef<Promise<void> | null>(null);
  const celebrationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadInteractions = useCallback(async () => {
    if (viewerProfileId === null) { setLoading(false); return; }
    if (loadInFlight.current) return loadInFlight.current;
    const task = (async () => {
      setLoading(true);
      setLoadError("");
      try {
        const supabase = createClient();
        const results = await Promise.all([supabase.rpc("list_incoming_likes"), supabase.rpc("list_my_matches"), supabase.rpc("discover_profile_photos")]);
        const incomingResult = results[0];
        const matchesResult = results[1];
        const photoResult = results[2];
        if (incomingResult.error) throw incomingResult.error;
        if (matchesResult.error) throw matchesResult.error;
        const incoming = (incomingResult.data ?? []) as InteractionProfile[];
        const mutual = (matchesResult.data ?? []) as InteractionProfile[];
        setIncomingLikes(incoming);
        setMatches(mutual);
        if (photoResult.error) {
          console.error("Could not load interaction profile photos", photoResult.error);
          setPhotos({});
        } else {
          const allowedIds = new Set([...incoming, ...mutual].map((item) => item.profile_id));
          const nextPhotos: Record<number, string> = {};
          const orderedPhotos = [...((photoResult.data ?? []) as DiscoveryPhoto[])].sort((a, b) => a.photo_position - b.photo_position);
          for (const photo of orderedPhotos) if (allowedIds.has(photo.profile_id) && !nextPhotos[photo.profile_id]) nextPhotos[photo.profile_id] = photo.photo_path;
          setPhotos(nextPhotos);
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
  useEffect(() => () => { if (celebrationTimer.current) clearTimeout(celebrationTimer.current); }, []);

  async function likeBack(profile: InteractionProfile) {
    if (viewerProfileId === null || busyProfileId !== null || matchCelebration) return;
    setBusyProfileId(profile.profile_id);
    try {
      const supabase = createClient();
      const result = await supabase.from("likes").insert({ from_id: viewerProfileId, to_id: profile.profile_id });
      if (result.error && result.error.code !== "23505") throw result.error;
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

  const refreshButton = <button className="interaction-refresh-icon" type="button" onClick={() => void loadInteractions()} disabled={loading || busyProfileId !== null} aria-label="Atualizar conexões" title="Atualizar conexões"><span aria-hidden="true">⟳</span></button>;
  return (
    <div className="interaction-sections">
      <section className="strip-section" id="matches">
        <div className="strip-heading"><div><h3>Matches</h3><p>Conexões com interesse mútuo</p></div>{refreshButton}</div>
        {loading ? <div className="empty-strip">Carregando seus Matches...</div> : matches.length ? <InteractionCarousel items={matches} kind="match" photos={photos} busyProfileId={busyProfileId} onLikeBack={likeBack} /> : <div className="empty-strip"><span className="empty-avatar">♡</span><span>Seus Matches aparecerão aqui quando houver curtidas mútuas.</span></div>}
      </section>
      <section className="strip-section" id="curtidas">
        <div className="strip-heading"><div><h3>Curtiram você</h3><p>Pessoas que demonstraram interesse</p></div>{refreshButton}</div>
        {loadError && <p className="interaction-error" role="alert">{loadError}</p>}
        {loading ? <div className="empty-strip">Carregando curtidas...</div> : incomingLikes.length ? <InteractionCarousel items={incomingLikes} kind="incoming" photos={photos} busyProfileId={busyProfileId} onLikeBack={likeBack} /> : <div className="empty-strip"><span className="empty-avatar">✧</span><span>Quando alguém curtir seu perfil, aparecerá aqui.</span></div>}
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
  const [profileIndex, setProfileIndex] = useState(0);
  const [photoPathsByProfile, setPhotoPathsByProfile] = useState<Record<number, string[]>>({});
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchMessage, setSearchMessage] = useState("Defina suas preferências e aplique os filtros para buscar perfis públicos.");
  const [cardMotion, setCardMotion] = useState<CardMotion>(null);
  const [isActing, setIsActing] = useState(false);
  const [actionNotice, setActionNotice] = useState("");
  const transitionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transitionLock = useRef(false);
  const searchInFlight = useRef(false);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadOwnProfile() {
      try {
        const supabase = createClient();
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) return;
        const { data, error } = await supabase.from("people").select("id, data").eq("user_id", user.id).maybeSingle();
        if (error) throw error;
        if (!cancelled) {
          setViewerProfileId(data?.id ?? null);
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

  function animateToProfile(nextIndex: number, exitDirection: "left" | "right") {
    if (transitionLock.current || nextIndex < 0 || nextIndex >= profiles.length) return;
    transitionLock.current = true;
    setCardMotion(exitDirection === "left" ? "next" : "previous");
    if (transitionTimer.current) clearTimeout(transitionTimer.current);
    transitionTimer.current = setTimeout(() => {
      setProfileIndex(nextIndex);
      setActivePhotoIndex(0);
      setCardMotion(exitDirection === "left" ? "settling-next" : "settling-previous");
      transitionTimer.current = setTimeout(() => {
        setCardMotion(null);
        transitionLock.current = false;
        transitionTimer.current = null;
      }, 300);
    }, 260);
  }

  function changeProfile(direction: number) {
    setActionNotice("");
    const nextIndex = Math.max(0, Math.min(profiles.length - 1, profileIndex + direction));
    if (nextIndex === profileIndex) return;
    animateToProfile(nextIndex, direction > 0 ? "left" : "right");
  }

  function animateRemoveCurrentProfile(profileId: number) {
    if (transitionLock.current) return;
    transitionLock.current = true;
    const moveDirection = profileIndex < profiles.length - 1 ? "next" : "previous";
    setCardMotion(moveDirection);
    if (transitionTimer.current) clearTimeout(transitionTimer.current);
    transitionTimer.current = setTimeout(() => {
      setProfiles((current) => current.filter((item) => item.profile_id !== profileId));
      setProfileIndex((currentIndex) => moveDirection === "previous" ? Math.max(0, currentIndex - 1) : currentIndex);
      setActivePhotoIndex(0);
      if (profiles.length <= 1) {
        setSearchMessage("Você já avaliou todos os perfis desta busca. Aplique os filtros novamente para atualizar.");
        setCardMotion(null);
        transitionLock.current = false;
        transitionTimer.current = null;
        return;
      }
      setCardMotion(moveDirection === "next" ? "settling-next" : "settling-previous");
      transitionTimer.current = setTimeout(() => {
        setCardMotion(null);
        transitionLock.current = false;
        transitionTimer.current = null;
      }, 300);
    }, 260);
  }

  async function passProfile() {
    const profile = profiles[profileIndex];
    if (isActing || transitionLock.current || !profile) return;
    setIsActing(true);
    setActionNotice("");
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("pass_profile", { p_target_profile_id: profile.profile_id });
      if (error) throw error;
      setActionNotice("Perfil movido para Perfis passados.");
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
    if (!profile || viewerProfileId === null || isActing || transitionLock.current) return;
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

  useEffect(() => () => {
    if (transitionTimer.current) clearTimeout(transitionTimer.current);
  }, []);

  async function searchProfiles(nextValues = filterValues) {
    if (isActing || searchInFlight.current) return;
    searchInFlight.current = true;
    if (transitionTimer.current) clearTimeout(transitionTimer.current);
    transitionLock.current = false;
    setCardMotion(null);
    setIsSearching(true);
    setSearchMessage("Buscando perfis...");
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("discover_profiles_filtered", {
        p_filters: buildFilterPayload(nextValues),
      });
      if (error) throw error;
      const results = (data ?? []) as DiscoveryProfile[];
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
      setProfiles(results);
      setProfileIndex(0);
      setCardMotion(null);
      transitionLock.current = false;
      setActionNotice("");
      setSearchMessage(results.length ? results.length + " perfil(is) encontrado(s) com informações públicas compatíveis." : "Nenhum perfil público encontrado com esses critérios. Tente ampliar seus filtros.");
    } catch (error) {
      console.error("Discovery search failed", error);
      setSearchMessage("Não foi possível realizar a busca agora. Tente novamente.");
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
          <span>incluna</span>
        </a>
        <button className="sidebar-toggle" type="button" onClick={() => setFiltersOpen((open) => !open)} aria-label={filtersOpen ? "Recolher filtros" : "Expandir filtros"} aria-expanded={filtersOpen} title={filtersOpen ? "Recolher filtros" : "Expandir filtros"}><span aria-hidden="true">{filtersOpen ? "←" : "→"}</span></button>

        <div className="sidebar-intro">
          <span className="eyebrow">ENCONTRE SUA SINTONIA</span>
          <h1>Conexões que fazem sentido.</h1>
          <p>Mais afinidade. Menos julgamentos.</p>
        </div>

        <nav className="main-nav" aria-label="Navegação principal">
          <a className="nav-link active" href="#descobrir"><span>◈</span> Descobrir</a>
          <a className="nav-link" href="#recomendados"><span>✧</span> Recomendações</a>
          <Link className="nav-link" href="/perfis-passados"><span>↶</span> Perfis passados</Link>
          <a className="nav-link" href="#matches"><span>♡</span> Matches</a>
          <a className="nav-link" href="#curtidas"><span>◎</span> Curtiram você</a>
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
                {filter.groups.map((group) => (
                  <details className="filter-subgroup" key={group.title}>
                    <summary><span>{group.title}</span><span className="filter-chevron" aria-hidden="true" /></summary>
                    <div className="discovery-filter-fields">
                      {group.fields.filter((field: ProfileFieldDefinition) => field.id !== "basics.display_name").map((field: ProfileFieldDefinition) => (
                        <div className="discovery-filter-control" key={field.id}>
                          {field.type === "select" ? <span className="discovery-filter-label">{field.label}</span> : <label htmlFor={field.id === "basics.age" ? "filter-basics-age-min" : "filter-" + field.id}>{field.label}</label>}
                          {field.id === "basics.age" ? (
                            <div className="discovery-age-range">
                              <input id="filter-basics-age-min" type="number" min={18} max={100} step={1} placeholder="Mín." value={getTextFilterValue("basics.age.min")} onChange={(event) => updateFilter("basics.age.min", event.target.value)} aria-label="Idade mínima" />
                              <input id="filter-basics-age-max" type="number" min={18} max={100} step={1} placeholder="Máx." value={getTextFilterValue("basics.age.max")} onChange={(event) => updateFilter("basics.age.max", event.target.value)} aria-label="Idade máxima" />
                            </div>
                          ) : field.id === "basics.city" ? (
                            <input id={"filter-" + field.id} type="text" maxLength={100} placeholder="Qualquer cidade" value={getTextFilterValue(field.id)} onChange={(event) => updateFilter(field.id, event.target.value)} />
                          ) : (
                            <MultiSelectFilter
                              label={field.label}
                              options={field.options ?? []}
                              selected={Array.isArray(filterValues[field.id]) ? filterValues[field.id] as string[] : []}
                              onToggle={(option) => toggleFilterOption(field.id, option)}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
            </details>
          ))}
          <div className="discovery-filter-actions">
            <button type="button" onClick={() => { setFilterValues({}); void searchProfiles({}); }} disabled={isSearching || isActing}>Limpar filtros</button>
            <button type="button" className="apply-discovery-filters" onClick={() => void searchProfiles()} disabled={isSearching || isActing}>{isSearching ? "Buscando..." : "Aplicar filtros"}</button>
          </div>
          <p className="discovery-search-message" role="status" aria-live="polite">{searchMessage}</p>
          <p className="privacy-hint"><span>♧</span> A busca considera somente informações que a pessoa escolheu compartilhar. Campos privados ou não preenchidos não são usados como incompatibilidade.</p>
        </div>

        <div className="sidebar-bottom">
          <div className="prototype-label"><span /> Ambiente de desenvolvimento</div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="breadcrumb"><Link href="/" className="breadcrumb-home">Incluna</Link> <span>/</span> Descobrir</div>
          <div className="topbar-right">
            <button className="messages-link" type="button" disabled aria-label="Messages — em breve" title="Chat global — em breve">Messages <span aria-hidden="true">✉</span></button>
            <Link className="profile-link" href="/perfil">Perfil <span>↗</span></Link>
            <Link className="settings-link" href="/configuracoes" aria-label="Configurações" title="Configurações">⚙</Link>
          </div>
        </header>

        <div className="content-area" id="descobrir">
          <section className="welcome-row">
            <div>
              <span className="eyebrow">UM ESPAÇO PARA CONEXÕES REAIS</span>
              <h2>Conhecer alguém vai além da primeira impressão.</h2>
            </div>
            <p>Personalidade, interesses, valores e estilo de vida ajudam a contar uma história mais completa.</p>
          </section>

          <section className="recommendations" id="recomendados">
            <div className="section-title">
              <div><span className="eyebrow">CURADORIA</span><h3>Talvez você combine com...</h3></div>
              <span className="muted-label">Recomendações</span>
            </div>
            <div className="recommendation-empty">
              <span className="sparkle">✳</span>
              <span>As recomendações aparecerão aqui quando essa etapa estiver conectada aos dados reais.</span>
            </div>
          </section>

          <ProfileSwitcher profile={profiles[profileIndex] ?? null} previousProfile={profiles[profileIndex - 1] ?? null} nextProfile={profiles[profileIndex + 1] ?? null} profileCount={profiles.length} profileIndex={profileIndex} hasSearched={hasSearched} photoPaths={photoPathsByProfile[profiles[profileIndex]?.profile_id ?? -1] ?? []} previousPhotoPath={photoPathsByProfile[profiles[profileIndex - 1]?.profile_id ?? -1]?.[0] ?? null} nextPhotoPath={photoPathsByProfile[profiles[profileIndex + 1]?.profile_id ?? -1]?.[0] ?? null} activePhotoIndex={activePhotoIndex} cardMotion={cardMotion} isActing={isActing} canLike={viewerProfileId !== null} actionNotice={actionNotice} onChangeProfile={changeProfile} onChangePhoto={setActivePhotoIndex} onLike={() => void likeProfile()} onPass={passProfile} />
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
