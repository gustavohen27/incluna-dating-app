const filters = [
  { title: "Faixa etária", detail: "18 — 40 anos" },
  { title: "Personalidade", detail: "Big Five, MBTI e outros" },
  { title: "Aparência", detail: "Preferências físicas" },
  { title: "Estilo de vida", detail: "Hábitos, valores e interesses" },
];

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true">i</span>;
}

function EmptyProfileCard() {
  return (
    <section className="discovery-card" aria-label="Área de descoberta">
      <div className="card-topline">
        <span className="eyebrow">DESCUBRA COM CALMA</span>
        <span className="card-counter">— / —</span>
      </div>
      <div className="profile-placeholder">
        <div className="placeholder-orbit orbit-one" />
        <div className="placeholder-orbit orbit-two" />
        <div className="placeholder-symbol">i</div>
        <span className="placeholder-caption">Uma conexão começa com curiosidade.</span>
      </div>
      <div className="profile-card-footer">
        <div>
          <span className="eyebrow">SEU PRÓXIMO ENCONTRO</span>
          <h2>Perfis compatíveis</h2>
          <p>Quando a descoberta estiver disponível, você verá aqui pessoas que escolheram compartilhar seu perfil.</p>
        </div>
        <div className="compatibility-note">
          <span className="compatibility-dot" />
          Compatibilidade além da aparência
        </div>
      </div>
    </section>
  );
}

function ProfileStrip({ title, description }: { title: string; description: string }) {
  return (
    <section className="strip-section">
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
  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Incluna início">
          <BrandMark />
          <span>incluna</span>
        </a>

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

        <div className="filter-panel">
          <div className="filter-heading">
            <div>
              <span className="eyebrow">SUA BUSCA</span>
              <h2>Preferências</h2>
            </div>
            <span className="filter-icon">⌘</span>
          </div>
          {filters.map((filter) => (
            <details className="filter-item" key={filter.title}>
              <summary>
                <span>{filter.title}</span>
                <span className="filter-plus">＋</span>
              </summary>
              <p>{filter.detail}</p>
            </details>
          ))}
          <p className="privacy-hint"><span>♧</span> Você só poderá filtrar informações que outras pessoas escolherem compartilhar.</p>
        </div>

        <div className="sidebar-bottom">
          <a href="#perfil">Meu perfil <span>↗</span></a>
          <a href="#configuracoes">Configurações <span>⚙</span></a>
          <div className="prototype-label"><span /> Ambiente de desenvolvimento</div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="breadcrumb">Incluna <span>/</span> Descobrir</div>
          <div className="topbar-right">
            <span className="connection-mode">Amizade <i /> Romance</span>
            <div className="avatar-initial" aria-label="Área da conta">i</div>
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
              <div>
                <span className="eyebrow">CURADORIA</span>
                <h3>Talvez você combine com...</h3>
              </div>
              <span className="muted-label">Recomendações</span>
            </div>
            <div className="recommendation-empty">
              <span className="sparkle">✳</span>
              <span>As recomendações aparecerão aqui quando essa etapa estiver conectada aos dados reais.</span>
            </div>
          </section>

          <EmptyProfileCard />

          <div className="lower-sections">
            <ProfileStrip title="Matches" description="Conexões com interesse mútuo" />
            <ProfileStrip title="Curtiram você" description="Pessoas que demonstraram interesse" />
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
