"use client";

import Link from "next/link";
import { useRef, useState } from "react";

const filters = [
  { title: "Basic", groups: [
    { title: "Informações pessoais", fields: ["Idade", "Cidade"] },
    { title: "Relacionamentos", fields: ["Objetivo", "Estado de relacionamento", "Tipo de relacionamento"] },
  ] },
  { title: "Personality", groups: [
    { title: "MBTI", fields: ["16 tipos MBTI"] },
    { title: "Big Five", fields: ["Big 5 (SLOAN)", "Extroversão", "Neuroticismo", "Conscienciosidade", "Amabilidade", "Abertura"] },
    { title: "Outros sistemas", fields: ["Enneagram", "Socionics", "Alignment", "Instinctual Variant", "Tritype", "Temperaments", "Classic Jungian"] },
  ] },
  { title: "Appearance", groups: [
    { title: "Cabelo", fields: ["Cor do cabelo", "Tipo de cabelo"] },
    { title: "Corpo", fields: ["Tipo corporal", "Formato corporal"] },
    { title: "Traços faciais", fields: ["Nariz", "Formato dos olhos", "Cor dos olhos", "Formato do rosto"] },
  ] },
  { title: "Lifestyle", groups: [
    { title: "Família", fields: ["Filhos"] },
    { title: "Hábitos", fields: ["Academia", "Bebidas", "Tabagismo"] },
    { title: "Outros", fields: ["Educação", "Zodíaco"] },
  ] },
];

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true">i</span>;
}

function ProfileSwitcher() {
  const [activePhoto, setActivePhoto] = useState(0);
  const photosAvailable = false;

  function changePhoto(direction: number) {
    if (!photosAvailable) return;
    setActivePhoto((current) => current + direction);
  }

  return (
    <section className="switcher-section" aria-label="Visualizador de perfis recomendados">
      <div className="switcher-heading">
        <div>
          <span className="eyebrow">DESCUBRA COM CALMA</span>
          <h2>Uma pessoa de cada vez.</h2>
        </div>
        <span className="switcher-count">— / —</span>
      </div>

      <div className="profile-stage">
        <div className="neighbor-card neighbor-left" aria-hidden="true">
          <div className="neighbor-photo"><span>?</span></div>
          <div className="neighbor-meta"><i /><i /></div>
        </div>

        <button className="switch-arrow previous" type="button" onClick={() => changePhoto(-1)} disabled aria-label="Voltar ao perfil anterior">
          <span>‹</span>
        </button>

        <div className="main-profile-frame">
          <div className="main-photo">
            <div className="photo-placeholder-mark">i</div>
            <div className="photo-caption">
              <span className="photo-eyebrow">SEU PRÓXIMO ENCONTRO</span>
              <strong>Nome do perfil <span>—</span></strong>
            </div>
            <span className="photo-status">Nenhum perfil disponível ainda</span>
          </div>
          <div className="photo-thumbnails" aria-label="Outras fotos do perfil">
            {[0, 1, 2, 3].map((index) => (
              <button
                className={`thumbnail-slot ${activePhoto === index ? "selected" : ""}`}
                key={index}
                type="button"
                disabled
                aria-label={`Foto ${index + 1}`}
              >
                <span>＋</span>
              </button>
            ))}
          </div>
        </div>

        <button className="switch-arrow next" type="button" onClick={() => changePhoto(1)} disabled aria-label="Ir para o próximo perfil">
          <span>›</span>
        </button>

        <div className="neighbor-card neighbor-right" aria-hidden="true">
          <div className="neighbor-photo"><span>?</span></div>
          <div className="neighbor-meta"><i /><i /></div>
        </div>
      </div>

      <p className="switcher-hint">Use as setas para voltar ou avançar entre perfis. Os perfis vizinhos ficam desfocados até serem selecionados.</p>
    </section>
  );
}

function ProfileInformation() {
  const matchCategories = [
    { label: "Personalidade", detail: "Big Five e preferências de convivência" },
    { label: "Estilo de vida", detail: "Rotina e hábitos" },
    { label: "Interesses e valores", detail: "Afinidades declaradas" },
    { label: "Objetivos de conexão", detail: "O que cada pessoa procura" },
  ];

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
          <strong>Compatibilidade com seus filtros</strong>
          <span>Indicadores estimados</span>
        </div>
        {matchCategories.map((category) => (
          <div className="match-row" key={category.label}>
            <div className="match-row-copy">
              <strong>{category.label}</strong>
              <small>{category.detail}</small>
            </div>
            <div className="match-row-meter" role="progressbar" aria-label={category.label + ": aguardando dados"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}>
              <span />
            </div>
            <span className="match-row-value" aria-label="Ainda sem cálculo">—</span>
          </div>
        ))}
        <p className="match-disclaimer">Os percentuais aparecerão somente quando existirem dados suficientes e filtros definidos. Campos não informados não serão tratados como incompatibilidade.</p>
      </div>
      <div className="information-empty">
        <span className="information-symbol">✧</span>
        <div>
          <strong>As informações do perfil aparecem aqui.</strong>
          <p>Personalidade, interesses, valores e estilo de vida — somente os dados que a pessoa escolher tornar públicos.</p>
        </div>
      </div>
    </section>
  );
}

function ProfileStrip({ title, description, id }: { title: string; description: string; id: string }) {
  return (
    <section className="strip-section" id={id}>
      <div className="strip-heading">
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <span className="strip-arrow" aria-hidden="true">↗</span>
      </div>
      <div className="empty-strip">
        <span className="empty-avatar">✳</span>
        <span>Este espaço será preenchido quando houver conexões.</span>
      </div>
    </section>
  );
}

export default function HomePage() {
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [sidebarScrolling, setSidebarScrolling] = useState(false);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
          {filters.map((filter) => (
            <details className="filter-item" key={filter.title}>
              <summary><span>{filter.title}</span><span className="filter-chevron" aria-hidden="true" /></summary>
              <div className="filter-subgroups">
                {filter.groups.map((group) => (
                  <details className="filter-subgroup" key={group.title}>
                    <summary><span>{group.title}</span><span className="filter-chevron" aria-hidden="true" /></summary>
                    <ul>{group.fields.map((field) => <li key={field}>{field}</li>)}</ul>
                  </details>
                ))}
              </div>
            </details>
          ))}
          <p className="privacy-hint"><span>♧</span> Você só poderá filtrar informações que outras pessoas escolherem compartilhar.</p>
        </div>

        <div className="sidebar-bottom">
          <div className="prototype-label"><span /> Ambiente de desenvolvimento</div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="breadcrumb">Incluna <span>/</span> Descobrir</div>
          <div className="topbar-right">
            <div className="connection-mode" aria-label="Alternar entre amizade e romance">
              <span>Amizade</span><i /><span>Romance</span>
            </div>
            <button className="messages-link" type="button" disabled aria-label="Messages — em breve" title="Chat global — em breve">Messages <span aria-hidden="true">✉</span></button>
            <Link className="profile-link" href="/perfil">Perfil <span>↗</span></Link>
            <a className="settings-link" href="#configuracoes" aria-label="Configurações" title="Configurações">⚙</a>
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

          <ProfileSwitcher />
          <ProfileInformation />

          <div className="lower-sections">
            <ProfileStrip title="Matches" description="Conexões com interesse mútuo" id="matches" />
            <ProfileStrip title="Curtiram você" description="Pessoas que demonstraram interesse" id="curtidas" />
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
