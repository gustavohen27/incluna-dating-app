# Incluna — Product and UI specification

**Status:** working specification  
**Repository branch:** `security/profile-photo-integration`  
**Last updated:** 2026-11-27

This document preserves product decisions and the initial discovery-page layout so they remain available across conversations and contributors. It is a living specification: confirmed decisions are separated from planned ideas and unresolved implementation details.

## 1. Product identity

Incluna is a platform for meaningful human connections. Friendship and romantic relationships are equally valid goals from the beginning; this is not a dating-only product with friendship added later.

The product should help people discover compatible connections through personality, values, interests, lifestyle, and preferences while respecting privacy and individual choice.

## 2. Product principles

- Friendship and romantic connection have equal importance.
- One general compatibility system is used. Connection goals can guide filters and recommendations, but do not create separate compatibility scores.
- Personality, values, interests, lifestyle, and preferences are central to compatibility.
- Big Five is the more empirically established personality framework. MBTI, Enneagram, Socionics, Tritype, and similar systems may complement it, but must not be presented as scientifically equivalent.
- Physical appearance can be used as a filter, but must not increase or decrease the general compatibility score.
- No public beauty rankings.
- No public exposure of a person's information without their permission.
- Monetization should be sustainable without exploiting users or interfering with finding a connection.
- A match establishes mutual interest and may unlock chat in the future. A match does not unlock private profile information or special viewing privileges.

## 3. Initial discovery-page layout

The discovery page uses a persistent, full-height search sidebar on the left and a vertically organized discovery workspace on the right. The intended hierarchy is: recommended profiles at the top, the main swipe/discovery interface in the center, and Matches and Liked You at the bottom.

### Desktop structure

1. **Left sidebar — full-height search and filters**
   - Occupies the full available height of the application viewport.
   - Search and filters remain in this sidebar while the user browses.
   - Age range.
   - Personality.
   - Appearance.
   - Lifestyle.
   - Other relevant discovery filters.
   - Filters must operate only on information the viewer is authorized to use.

2. **Top of the main area — recommended profiles carousel**
   - A horizontal carousel of recommended or interesting profiles.
   - Positioned at the top of the main content area, above the swipe interface.
   - It is supplementary to the main discovery flow and follows the same visibility and privacy rules.

3. **Center of the main area — swipe/discovery interface**
   - Preserve the large profile-photo card and swipe-oriented interaction.
   - Large primary profile photo is the visual focus.
   - The bottom of the photo/card may show only the person's display name and age, and only when each field is public and the person has enabled its display.
   - Compatibility indicators appear over the lower central area of the photo, using subtle/transparent backgrounds and icons.
   - Main actions include dismissing/skipping and liking.
   - Do not overlay unrelated profile details on the main photo.

4. **Bottom of the main area — Matches and Liked You**
   - Two distinct horizontal sections, stacked vertically rather than placed side by side.
   - Matches occupies one row; Liked You occupies the other row.
   - Each section uses compact profile thumbnails.
   - Show at most display name and age, subject to the same visibility rules.
   - A mutual match does not reveal any additional profile fields.

### Discovery layout sketch

```text
+----------------------+----------------------------------------------+
|                      | RECOMMENDED PROFILES                         |
|                      | [profile] [profile] [profile] [profile]  >   |
|                      +----------------------------------------------+
| SEARCH / FILTERS     |                                              |
|                      |             +----------------------+         |
| Age                  |             |                      |         |
| Personality          |             |   LARGE PROFILE      |         |
| Appearance           |             |   PHOTO              |         |
| Lifestyle            |             |                      |         |
| Other filters        |             | Compatibility        |         |
|                      |             | indicators           |         |
|                      |             +----------------------+         |
|                      |              Name, age (if public)           |
|                      |              Skip              Like          |
|                      +----------------------------------------------+
|                      | MATCHES                                      |
|                      | [thumbnail] [thumbnail] [thumbnail]  >       |
|                      +----------------------------------------------+
|                      | LIKED YOU                                    |
|                      | [thumbnail] [thumbnail] [thumbnail]  >       |
+----------------------+----------------------------------------------+
```

The sidebar spans the full vertical height. The recommended carousel sits above the main swipe card. Matches and Liked You are separate sections at the bottom, stacked one above the other. This sketch defines the intended information hierarchy, not final dimensions, colors, or exact component styling. Responsive behavior for smaller screens remains to be designed.

## 4. Profile page — planned dedicated destination

Profile editing should become a separate page dedicated to the user's own profile, rather than remaining inside sidebar expanders.

Proposed sections:

- **Basics:** name, age, city, gender, connection goals, and relationship preferences.
- **Personality:** Big Five and complementary personality systems.
- **Appearance:** physical characteristics.
- **Lifestyle:** habits, interests, religion, and other lifestyle fields.
- **Privacy:** individual public/private controls for each field.
- **Photos:** photo management and photo-specific publication/access controls.

The page should make it easy to understand and edit profile information without mixing profile management with discovery.

This is a planned direction, not yet an implemented page. Exact navigation, layout, and save behavior should be designed before implementation. The existing profile data and stable field IDs should be preserved.

## 5. Profile data and privacy

- Profile fields have independent visibility settings: `public` or `private`.
- All fields default to private, including existing profiles without an explicit visibility entry.
- A public setting is necessary but not sufficient for discovery: the field must also be explicitly approved by the server-side discovery allowlist and have a stored value.
- Missing or private fields must not participate in another user's filters, search results, or compatibility calculations.
- Private values must not be inferable through result counts, filters, scores, or other indirect behavior.
- Name and age may be required during registration while remaining optional to display.
- A display preference may hide a public field; it must never reveal a private field.
- Photos have separate privacy/publication rules. A field visibility setting does not authorize photo access.
- Public profile projections must use an explicit server-side allowlist. Do not fetch complete profiles and hide private fields only in the UI.
- Match status never changes field visibility.

## 6. Compatibility

- Use one overall compatibility model for friendship and romantic goals.
- Use personality, values, interests, lifestyle, and preferences where the relevant answers are available and public to the viewer.
- Do not treat missing/private answers as negative answers.
- Physical appearance may be filterable but is excluded from the compatibility score.
- Show compatibility category indicators only when enough authorized information exists to calculate them responsibly.
- Avoid presenting unsupported precision or implying that personality typologies are definitive science.

## 7. Profile schema and extensibility

Current implementation stores profile answers in `people.data` as a JSON object keyed by existing field labels. Stable IDs are maintained separately in `profile_schema.py`.

When adding a field:

1. Add the label and options in `tipos.py`.
2. Place it in exactly one category (except separately handled Age).
3. Add a permanent unique ID to `FIELD_IDS`.
4. Keep it private and out of discovery by default.
5. Only add it to the Python discovery allowlist and SQL RPC projection after privacy review.
6. Add/update tests and relevant UI code.

Never derive persisted IDs from labels or change an existing ID just because a label is renamed or translated. Future custom questions should use a separate namespace and immutable question IDs.

## 8. Safety, trust, and account controls

- Users should be able to report and block other accounts.
- Blocking should remove profiles from discovery in both directions where appropriate.
- Reports should be private and accessible only to authorized parties.
- Account deletion should remove the user's profile and associated photos according to the deletion policy.
- Legal consent records and sensitive consent metadata must never be included in public profile projections.

## 9. Report retention and account deletion

- Reports are normally retained for up to 180 days from submission.
- A report connected to an active safety investigation may be retained beyond that period while the investigation remains ongoing and the hold is justified.
- Once the investigation is concluded, the exceptional hold must be released; the report then becomes eligible for the normal administrative deletion process if its 180-day period has elapsed.
- Deleting either the reporter's or the reported person's profile must not automatically delete the report. The corresponding profile relationship is set to NULL, while the report content remains subject to the retention rule.
- Access to reports and retention-hold records must remain restricted. The application must never be allowed to create, modify, or release administrative retention holds.
- Deletion is initially a controlled manual administrative process; no automatic cleanup job is enabled.

## 9. Monetization direction

Monetization should support the service without exploiting users or obstructing the core goal of finding meaningful connections. Commerce or transactions inside the app are optional future ideas and must not interfere with discovery or matching.

## 10. Current implementation notes

The current prototype uses Python and Streamlit with Supabase Auth, Postgres, and Storage.

Known security foundations in the current work branch include:

- A dedicated `visibility` JSONB column with private-by-default behavior.
- Stable profile field IDs and a registry.
- A restricted `discover_profiles` RPC that projects explicitly public, allowlisted fields.
- Application discovery and match displays use the public projection rather than loading complete third-party profiles.
- The user has tested with two authenticated accounts: selected public fields appeared to the other account and private fields did not.

Remaining security work includes:

- Investigate the reported Zodiac field that did not appear despite being marked public. The field is in the current field registry and is intended to be in the discovery allowlist; verify that the source profile actually has a stored Zodiac value and that the SQL RPC projection matches the current code before changing policy.
- Complete tests for filtering, compatibility, and matches with two accounts.
- Restrict direct `people` SELECT to the owner's own row only after the RPC and application flow are fully validated; then remove the broad read policy.
- Review Storage photo read policies separately before exposing profile photos in discovery.
- Keep the public Streamlit deployment restricted until the security work is complete.

## 11. Planned sequence

1. Finish two-account privacy and discovery verification.
2. Diagnose the Zodiac field discrepancy.
3. Complete database row-level security and Storage photo policy work.
4. Add automated tests around privacy persistence and public projections.
5. Create the dedicated profile-management page.
6. Remove Fake/demo profile data in a separate, controlled cleanup.
7. Continue building discovery, compatibility, matching, and eventually chat.

## 12. Open design decisions

- Exact navigation mechanism for the dedicated profile page.
- Whether profile editing uses one save action per section or one save action for the full page.
- Final visual styling, spacing, and responsive behavior.
- Exact photo publication controls and how other users are authorized to view photos.
- Future custom questions and their impact on compatibility.


## 13. Frontend definitivo — decisão de 2026-11-30

A interface definitiva será construída separadamente do Streamlit, usando Next.js App Router, React e TypeScript. O Streamlit permanece como protótipo temporário para validar fluxos, sem receber uma reformulação extensa.

**Estado real do produto:** o Incluna ainda não tem usuários e não foi lançado publicamente. Qualquer tela de descoberta deve representar estados vazios ou conteúdo explicitamente ilustrativo; não deve sugerir que já existem perfis, matches ou atividade real.

A primeira fundação visual está em `frontend/`. Ela valida a estrutura geral de descoberta em desktop e mobile, com:
- navegação lateral e preferências de busca;
- área de recomendações;
- espaço central para descoberta;
- seções separadas de Matches e Curtiram você;
- avisos de privacidade e estados vazios.

Essa interface é estática e ainda não possui autenticação, conexão com Supabase ou ações funcionais. A implementação não deve ser confundida com um lançamento.

A arquitetura e as etapas de integração estão documentadas em `docs/frontend-architecture.md`.

**Próxima sequência recomendada:**
1. Revisar visualmente a fundação e ajustar a experiência responsiva.
2. Mapear os contratos já existentes de autenticação, perfil, privacidade, consentimento, fotos e exclusão.
3. Definir uma camada de acesso a dados do frontend que use apenas operações seguras já disponíveis ou contratos revisados.
4. Migrar primeiro autenticação e onboarding, validando segurança e isolamento.
5. Migrar perfil, privacidade e fotos por etapas.
6. Só então conectar descoberta, recomendações e matches às projeções autorizadas do backend.

Não criar uma segunda implementação das regras de negócio no React, não expor chaves privilegiadas no navegador e não alterar o banco como parte de uma etapa puramente visual.


## 14. Ajustes de descoberta aprovados — 2026-11-30

A interface de descoberta passa a seguir estas decisões visuais e de interação:

- Tema escuro como padrão geral do frontend.
- O link **Perfil** fica na barra superior, imediatamente ao lado direito do seletor Amizade/Romance. Não deve permanecer como item principal na barra lateral.
- O visualizador central é compacto e dimensionado conforme a proporção da foto disponível, sem ocupar desnecessariamente a tela.
- A moldura central exibe somente uma foto por vez. Miniaturas das outras fotos ficam logo abaixo; selecionar uma miniatura futuramente troca a foto principal sem criar uma colagem.
- Nome e idade, quando públicos e autorizados, aparecem sobre a parte inferior da foto.
- Duas setas navegam para o perfil anterior e o próximo. Os perfis vizinhos podem aparecer parcialmente nas laterais, com fotos e informações desfocadas/camufladas até que o perfil seja selecionado.
- O conteúdo detalhado do perfil fica abaixo do visualizador e acima das seções Matches e Curtiram você.
- As preferências de busca permanecem na barra lateral esquerda, como no layout original.
- O acesso a **Configurações** fica na barra superior, imediatamente à direita do botão **Perfil**, no canto superior direito.
- **Esta composição é o layout padrão aprovado para o frontend**, e deve ser preservada nas próximas etapas de implementação.
- Matches e Curtiram você permanecem em seções distintas e abaixo das informações do perfil.

**Comportamento de privacidade:** o desfoque lateral é um recurso visual, não uma autorização para enviar dados privados ao navegador. Somente dados públicos retornados por projeções autorizadas podem ser carregados; conteúdo privado não deve ser enviado e depois escondido com CSS.

**Estado da implementação visual:** a composição inicial em `frontend/app/page.tsx` e `frontend/app/globals.css` representa essa estrutura com estados vazios. Como o Incluna ainda não tem usuários nem foi lançado, setas e miniaturas estão desabilitadas e não há perfis ou fotografias fictícias. A navegação será ativada quando houver integração com dados reais e contratos seguros.


## 15. Organização hierárquica de filtros e campos do perfil — decisão de 2026-11-30

A mesma taxonomia será usada na busca de perfis e na escolha/preenchimento das informações do próprio perfil. A organização terá várias listas principais (categorias), por exemplo:

- **Basic:** campos básicos, incluindo nome, idade, cidade, objetivos e estado/tipo de relacionamento. Se a categoria não tiver volume suficiente para justificar subdivisão, todos os campos aparecem diretamente nela.
- **Personality:** possui subcategorias quando necessário. No mínimo, **MBTI**, **Big Five** e **Outros sistemas**. MBTI contém suas opções; Big Five agrupa SLOAN e as cinco dimensões; outros sistemas agrupam Enneagram, Socionics, Alignment, Instinctual Variant, Tritype, Temperaments e Classic Jungian.
- **Appearance:** campos de aparência diretamente na lista principal enquanto não houver volume que justifique subcategorias.
- **Lifestyle:** campos de estilo de vida diretamente na lista principal enquanto não houver volume que justifique subcategorias.

Regra geral: criar subcategorias somente quando uma lista principal tiver muitos campos/opções e a subdivisão melhorar a navegação. Não criar níveis vazios ou subcategorias artificiais. As categorias principais devem permanecer visíveis e consistentes entre a barra de pesquisa e a página de perfil; os subtipos e opções devem corresponder aos mesmos IDs estáveis do registro profile_schema.py.

Na pesquisa, cada categoria/subcategoria organiza os filtros disponíveis. Na página de perfil, a mesma árvore organiza as escolhas de respostas e suas configurações de visibilidade. A pesquisa só poderá filtrar respostas que estejam públicas, tenham valor e sejam autorizadas pela projeção de descoberta. Ausência de resposta ou campo privado nunca pode ser interpretado como resposta negativa.

## 16. Grade de fotos do perfil — decisão de 2026-11-30

A área de fotos do próprio perfil usará uma grade assimétrica de até seis fotos:

- Uma foto principal em formato quadrado, posicionada no canto superior esquerdo e ocupando uma área equivalente a 2×2 células.
- Cinco fotos secundárias menores ocupam as cinco células restantes de uma grade 3×3, contornando a foto principal e avançando para a direita e para baixo.
- A primeira posição é sempre a foto principal; as demais são secundárias. A interface deve deixar clara a posição principal.
- A grade deve funcionar em telas menores, manter proporções quadradas e não distorcer as imagens.
- Se houver menos de seis fotos, as posições restantes podem aparecer como espaços vazios para adicionar fotos, respeitando o limite atual de seis.

A apresentação visual não altera as regras já existentes: bucket privado, consentimento separado para armazenamento/processamento, publicação individual, fotos privadas por padrão, autorização por Storage/RPC e limite de seis. Nenhuma foto pode ser exibida a terceiros apenas por estar na grade de gerenciamento. O frontend deve carregar somente caminhos autorizados e URLs obtidas por fluxo seguro; nunca confiar em CSS para esconder uma foto privada.


## 17. Navegação recolhível e hierarquia de tipos — decisão de 2026-11-30

- Todas as categorias/abas de tipos na página de perfil começam recolhidas. Ao abrir uma categoria, seus subtipos também começam recolhidos; cada nível pode ser expandido independentemente.
- A descoberta usa a mesma interação hierárquica: categorias principais recolhidas por padrão, subcategorias recolhidas e opções somente visíveis após abrir o nível correspondente.
- Todas as categorias da descoberta seguem o mesmo padrão visual e comportamental. Usar subtipos quando a organização melhorar a leitura, sem exibir listas longas diretamente na categoria principal.
- A barra lateral de filtros da descoberta pode ser recolhida para a esquerda. O controle de recolher/expandir permanece sempre visível nos dois estados e deve ser acessível por teclado, com rótulo acessível.
- Em telas pequenas, a barra de filtros também pode ser recolhida; o controle continua visível e, quando expandida, os filtros permanecem acessíveis.
- O botão de retorno em páginas internas usa, sempre que adequado, um botão quadrado compacto com seta apontando para a esquerda, com nome acessível e dica de contexto.
- Esses controles são apenas de apresentação/navegação e não alteram regras de privacidade ou consultas de dados.


## 18. Edição de valores do perfil — decisão de 2026-11-30

A página de perfil permite editar cada resposta individualmente, sem misturar essa ação com o controle de visibilidade. Os campos e opções devem espelhar `tipos.py`, e cada campo deve usar seu ID imutável de `profile_schema.py`. Nome, idade e cidade são entradas livres com validação; campos enumerados usam opções controladas. Campos opcionais podem ficar sem resposta ou usar `Don't know`.

Gender, Interested in e Religion não fazem parte da edição genérica: continuam dependendo de consentimentos individuais. Limpar um campo opcional deve também torná-lo privado, para que um preenchimento futuro não seja publicado automaticamente.

A persistência precisa ser atômica por campo. Não implementar leitura-modificação-escrita de todo o JSONB no cliente/Server Action, pois edições simultâneas podem causar perda de atualizações. A proposta de RPC está em `supabase/manual_sql/20261130_profile_field_editing.sql` e exige revisão e aprovação antes de ser aplicada ao Supabase.


## 18. Edição de valores do perfil — decisão de 2026-11-30

A página de perfil permite editar cada resposta individualmente, sem misturar essa ação com o controle de visibilidade. Os campos e opções espelham `tipos.py`, e cada campo usa seu ID imutável de `profile_schema.py`. Nome e cidade são entradas livres com validação; idade é numérica; campos enumerados usam opções controladas. Campos opcionais podem ficar sem resposta ou usar `Don't know`.

Gender, Interested in e Religion não fazem parte da edição genérica: continuam dependendo de consentimentos individuais. Limpar um campo opcional também o torna privado, para que um preenchimento futuro não seja publicado automaticamente.

A persistência deve ser atômica por campo. Não implementar leitura-modificação-escrita de todo o JSONB no cliente/Server Action, pois edições simultâneas podem causar perda de atualizações. A proposta de RPC está em `supabase/manual_sql/20261130_profile_field_editing.sql` e exige revisão e aprovação antes de ser aplicada ao Supabase.
