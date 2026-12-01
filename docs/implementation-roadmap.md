# Incluna — Roadmap de implementação

Última revisão: 2026-12-01  
Branch de referência: `security/profile-photo-integration`

Este documento é a lista de acompanhamento do projeto. Marque itens como concluídos somente após evidência verificável (teste, build, revisão ou validação explícita). O backend deve permanecer independente do frontend para permitir futuros clientes Android e iOS.

## Regras de trabalho

- Priorizar segurança, privacidade e integridade dos dados antes de funcionalidades sociais.
- Supabase remoto: alterações de backend, banco, migrations e programação estão autorizadas pelo usuário; interface visual, estilos e mudanças de objetivo do produto exigem revisão do usuário.
- Toda alteração estrutural aprovada no Supabase deve ter migration versionada no GitHub.
- Não versionar segredos, `.env.local`, tokens, chaves secretas, `node_modules`, `.next` ou caches.
- Até o lançamento público, todos os perfis cadastrados no Incluna são pessoais/de teste; não há perfis de usuários reais. O proprietário do Incluna autoriza a modificação de qualquer perfil existente para desenvolvimento e testes antes do lançamento. Verificar o estado atual antes de operações e explicar previamente ações destrutivas relevantes.
- Não usar a conta cujo e-mail começa com `cryptocoin` sem novo acesso/autorização específica.
- Manter registro dos testes já executados para evitar repetições desnecessárias.

## 1. Segurança e backend — prioridade máxima

### Validado anteriormente
- [x] Supabase Auth, RLS e Storage privados como base do backend.
- [x] Descoberta protegida por RPC/projeção de dados.
- [x] Consentimento de fotos com trilha de auditoria e revogação.
- [x] Bloqueio de republicação após revogação do consentimento.
- [x] Limite de seis fotos, incluindo teste concorrente (seis objetos aceitos; sétimo rejeitado).
- [x] Processamento de imagens: JPEG normalizado, limite de dimensões e remoção de EXIF.
- [x] Exclusão de conta via Edge Function, com inventário de Storage e proteção contra corrida de uploads.
- [x] Testes de upload e limite de tamanho do corpo da requisição.
- [x] Histórico inicial das 13 migrations remotas recuperado e commitado em `032c7e9`; migration adicional de otimização aplicada e versionada em `20261201195823`.

### Revisão inicial dos avisos RLS (2026-12-01)
- [x] Leitura de grants, policies e privilégios efetivos nas quatro tabelas: nenhuma delas possui privilégio SELECT direto para `anon` ou `authenticated`; as duas tabelas em `private` também não têm USAGE de schema para `anon`. `account_deletion_state` concede a `service_role` somente SELECT e UPDATE entre os privilégios verificados. `report_retention_holds` não concede acesso direto às roles de aplicação verificadas.
- [x] Confirmado que as quatro tabelas estão com RLS habilitado e sem policies. Isso é compatível com bloqueio por padrão e parece intencional para tabelas internas; não criar policies só para eliminar o aviso do Advisor.
- [x] Revisado o caminho SQL indireto das tabelas internas: funções SECURITY DEFINER e triggers usam `search_path` fixo, as funções de escrita validam `auth.uid()`/estado da conta, e `report_retention_holds` não apareceu em funções SQL, views ou triggers. A confirmação no Dashboard mostrou `private` fora de Exposed schemas. A revisão da Edge Function de exclusão segue pendente para sessões.

### Revisão de funções SECURITY DEFINER e triggers (2026-12-01)
- [x] Inventariadas as funções SECURITY DEFINER em `public` e `private`, com grants efetivos para `anon`, `authenticated` e `service_role`.
- [x] Confirmado que as funções públicas de aplicação são wrappers `SECURITY INVOKER`, sem EXECUTE para `PUBLIC`/anon e com EXECUTE para `authenticated`.
- [x] Confirmado que as funções internas `SECURITY DEFINER` usam `search_path` fixo (`pg_catalog, private`, `pg_catalog, public`, ou vazio) e que as funções de escrita verificadas derivam o usuário de `auth.uid()` e verificam `account_can_write()`.
- [x] O wrapper público `public.session_is_active()` foi convertido para `SECURITY INVOKER`; o helper `private.session_is_active_impl()` continua `SECURITY DEFINER`, com EXECUTE somente para `authenticated` (necessário ao wrapper) e sem acesso para `PUBLIC`/`anon`. O schema `private` permanece fora dos schemas expostos.
- [x] Confirmado que as funções SECURITY DEFINER de trigger não têm EXECUTE concedido a `anon` ou `authenticated`; estão ligadas aos triggers esperados de Auth, profile_photos e Storage.
- [x] Revisados os wrappers: não fazem SQL dinâmico; delegam para implementações privadas. `set_my_primary_profile_photo` valida sessão, conta ativa e propriedade da foto antes de alterar posições.
- [x] Confirmado no Dashboard que `private` não está marcado em Exposed schemas da Data API.
- [x] Revisada a fronteira de execução do validador de sessão: wrapper público agora é `SECURITY INVOKER`; helper interno permanece protegido em schema não exposto, sem EXECUTE para `PUBLIC`/`anon`. Não foram revogados grants de forma cega.
- [x] Revisadas as implementações de descoberta/edição e os caminhos SQL para `report_retention_holds`; não foram encontrados usos indiretos em funções, views ou triggers. A função de exclusão foi inspecionada separadamente; invalidação estrita de JWTs permanece pendente.

### Pendências
- [ ] Investigar os avisos do Supabase Advisor: RLS ativo sem políticas em `private.consent_events`, `private.invite_config`, `public.account_deletion_state` e `public.report_retention_holds`. Confirmar privilégios, exposição e caminhos legítimos de acesso; não criar políticas automaticamente.
- [x] Corrigidos os 16 avisos `auth_rls_initplan`, substituindo chamadas diretas de `auth.uid()` por `(select auth.uid())` nas policies de `blocks`, `likes`, `people`, `profile_photos` e `reports`; o Advisor confirmou que os 16 avisos desapareceram.
- [x] Criados índices de cobertura para as seis FKs sinalizadas: `blocks.blocked_id`, `likes.to_id`, `report_retention_holds.created_by`, `report_retention_holds.released_by`, `reports.reported_id` e `reports.reporter_id`.
- [x] Mantido `report_retention_holds_active_idx`: não há evidência de que possa ser removido com segurança. O Advisor também sinaliza os novos índices como não utilizados porque as tabelas estão praticamente vazias; reavaliar após uso real.
- [ ] Reavaliar proteção contra senhas vazadas quando houver disponibilidade no plano/configuração, sem contratar recurso pago sem necessidade.
- [ ] Completar a matriz de testes de autorização: SELECT/INSERT/UPDATE/DELETE entre contas, identidade forjada e estados de conta. Acesso de fotos e descoberta para perfis bloqueados nos dois sentidos foi validado por SQL em 2026-12-01.
- [x] Smoke test SQL de RLS com claims simuladas e role `authenticated`: cada uma de duas contas de teste conseguiu ler apenas o próprio perfil (`people`), não o perfil da outra; `account_can_write()` retornou true para ambas. Teste somente leitura, dentro de transações revertidas; não substitui o teste HTTP completo.
- [ ] Completar testes de Storage: exclusão e concorrência via HTTP. A leitura RLS entre contas, consentimento, revogação e bloqueios nos dois sentidos foi validada por SQL.
- [x] A validação de sessão agora compara `session_id` do JWT com `auth.sessions` e rejeita sessões ausentes/expiradas. `account_can_write`, descoberta, lista de bloqueios e visualização de fotos publicadas usam a validação. A Edge Function `delete-account` consulta `public.session_is_active()` antes de iniciar/repetir a exclusão.
- [x] Inventariar funções SECURITY DEFINER, search_path, EXECUTE grants, wrappers e triggers; permanecem pendentes a confirmação de schemas expostos e a revisão completa de algumas implementações.
- [ ] Revisar limites antiabuso, rate limiting e logs sem dados pessoais desnecessários.

### Teste RLS interrompido — corrigir antes de repetir
O script `scripts/test_account_can_write_rls_http.py` está desatualizado para o estado conhecido das contas:
- Ele fixa `capislocooficial@gmail.com` ao perfil 90 e `teste7@gmail.com` ao perfil 89.
- A consulta de leitura realizada em 2026-12-01 encontrou somente `teste7@gmail.com` com perfil 89; não encontrou registro para `capislocooficial@gmail.com`.
- A tentativa recente falhou com `AuthApiError: Invalid login credentials`.
- Não repetir tentativas nem assumir que a senha está errada. Primeiro atualizar o script para verificar a existência/identidade das contas e dos perfis de forma segura, sem IDs de perfil obsoletos; então escolher duas contas de teste válidas e confirmar o estado delas.
- O script cria likes/blocks temporários entre contas e deve manter limpeza garantida em `finally`. Revisar esse comportamento antes de executá-lo novamente.

### Correção do estado deleting (2026-12-01)\n- [x] Atualizadas as policies de leitura própria em `people`, `profile_photos`, `likes`, `blocks` e `reports` para exigir `account_can_write()`; a criação de denúncias também exige conta ativa.\n- [x] Atualizada a policy `storage.objects` de leitura das próprias fotos para exigir conta ativa.\n- [x] Teste SQL com claims simuladas: conta `deleting` recebeu zero linhas em perfil, fotos, likes, blocks, reports e Storage; `account_can_write()` false. Conta `active` manteve leitura do próprio perfil e `account_can_write()` true. Ambos os testes foram somente leitura para o papel autenticado e executados em transações revertidas.\n- [x] Migration `20261201200644_block_reads_and_reports_during_account_deletion` aplicada ao Supabase e versionada no GitHub.\n\n## 2. Frontend e integração

### Validado anteriormente
- [x] Estrutura Next.js 15.5.x / React 19 / TypeScript criada em `frontend/`.
- [x] Build de produção passou em execução anterior confirmada pelo usuário.
- [x] Upload de fotos integrado ao backend.
- [x] Limite de seis fotos validado via HTTP (sétima foto retornou 409).
- [x] Autosave de campos validado após sair do campo e recarregar a página.
- [x] Arquitetura de frontend separada do backend documentada.

### Pendências
- [ ] Reexecutar lint e build na revisão atual e registrar resultados.
- [ ] Testar cadastro, confirmação de e-mail, login, logout e recuperação de sessão.
- [ ] Testar onboarding completo e criação inicial de perfil.
- [ ] Testar edição de campos, opções permitidas, visibilidade e persistência.
- [ ] Testar upload, ordenação, foto principal, exclusão e lightbox.
- [ ] Verificar estados de erro, carregamento, sessão expirada e rede indisponível.
- [ ] Validar responsividade e acessibilidade.
- [ ] Resolver/avaliar o warning de `<img>` somente após confirmar compatibilidade com URLs assinadas de fotos privadas.
- [ ] Manter configurações e segredos locais fora do Git.

## 3. Produto e funcionalidades sociais

- [ ] Finalizar descoberta de perfis e filtros.
- [ ] Validar projeção mínima de dados e preferências de privacidade em todos os caminhos.
- [ ] Implementar bloqueio e denúncia pela interface, integrados às regras do backend.
- [ ] Definir e implementar likes/matches com prevenção de duplicidade e abuso.
- [ ] Implementar amizade e namoro sem misturar consentimentos ou preferências.
- [ ] Implementar desbloqueio de chat somente após condição de match autorizada.
- [ ] Implementar chat com autorização por conversa, bloqueio, denúncia, rate limiting e política de retenção.
- [ ] Evoluir compatibilidade de personalidade (MBTI/Big Five e demais dimensões) sem criar pontuação pública de beleza.
- [ ] Validar filtros e compatibilidade com dados de teste representativos.

## 4. Preparação para lançamento

- [ ] Revisar Termos de Uso, Política de Privacidade, consentimentos e fluxos LGPD.
- [ ] Definir retenção e moderação de denúncias.
- [ ] Preparar monitoramento, alertas, logs e resposta a incidentes.
- [ ] Revisar backups, recuperação e procedimento de restauração.
- [ ] Executar testes end-to-end em ambiente controlado.
- [ ] Preparar deploy do frontend e checklist de produção.
- [ ] Fazer revisão final de segurança e privacidade antes de abrir cadastro público.
- [ ] Planejar clientes Android/iOS reutilizando o backend atual.

## 5. Próxima sequência recomendada

1. Executar o teste RLS atualizado com duas contas descartáveis válidas.
2. Priorizar testes de Storage e autorização entre contas.
3. Revisar sessões e invalidação de JWTs no fluxo de exclusão.
4. Reavaliar os índices após existir volume real de dados.
5. Retomar validação completa do frontend e onboarding.
6. Só então avançar para matches e chat.

## Registro de sincronização

- 2026-12-01: commit `032c7e9` (`Restore Supabase migration history`) enviado à branch `security/profile-photo-integration`.
- As 13 migrations recuperadas já estavam aplicadas no Supabase remoto; a recuperação versionou o histórico, não reaplicou as alterações.


- 2026-12-01: commit `36570c1` (`Make account RLS test discover profiles safely`) atualizou o teste HTTP para receber duas contas descartáveis, autenticar e descobrir cada perfil pelo próprio `user_id`; removeu e-mails, UUIDs e IDs de perfil fixos. O script não foi executado nesta etapa.


- 2026-12-01: migration `20261201195823_optimize_rls_policies_and_fk_indexes` aplicada ao Supabase remoto e versionada na branch. Corrigiu 16 policies RLS e adicionou seis índices para FKs. Advisor pós-alteração: zero avisos `auth_rls_initplan` e zero FKs sem índice; sete avisos `unused_index` (os seis índices novos, ainda sem uso por falta de volume, e o índice pré-existente `report_retention_holds_active_idx`). Nenhum índice foi removido.

- 2026-12-01: smoke test RLS somente leitura executado com claims simuladas para dois perfis descartáveis existentes. Cada identidade leu apenas o próprio registro em `people`; acesso cruzado retornou zero linhas e `account_can_write()` retornou true. Nenhuma linha foi alterada.
\n\n- 2026-12-01: migration `20261201200644_block_reads_and_reports_during_account_deletion` aplicada e versionada. Bloqueia leituras próprias e criação de denúncias quando a conta está em `deleting`, inclusive leitura dos próprios objetos no Storage. Testes SQL confirmaram bloqueio total para a conta em exclusão e preservação da leitura para uma conta ativa.\n\n\n- 2026-12-01: migrations `20261201200747_enforce_active_auth_sessions_for_application_access` e `20261201200810_expose_current_session_validation_for_edge_functions` aplicadas e versionadas. A autorização agora exige uma sessão existente em `auth.sessions`, além do estado `active`; descoberta, bloqueios e visualização de fotos publicadas também verificam a sessão. Testes SQL: sessão real existente = true; `session_id` inexistente = false e nenhuma linha própria acessível.\n- 2026-12-01: Edge Function `delete-account` atualizada e implantada na versão 9. Antes de permitir a exclusão/repetição, valida a sessão por RPC usando o JWT recebido; sessão revogada ou inexistente retorna HTTP 401. Arquivo atualizado no GitHub.\n\n- 2026-12-01: restringido EXECUTE direto da função interna `private.session_is_active_impl()` para `PUBLIC`, `anon` e `authenticated`; ela permanece disponível somente aos wrappers/implementações SECURITY DEFINER que a utilizam. Migration `20261201200855_restrict_internal_session_validator_execution` aplicada e versionada.\n\n- 2026-12-01: teste SQL de isolamento do Storage com sessão real: conta de teste visualizou seis objetos próprios, zero objetos de outras contas e seis registros de foto privados; com `session_id` inexistente, visualizou zero objetos e zero registros. Nenhum objeto foi modificado.\n

- 2026-12-01: identidade pública padronizada como **Incluna**, com créditos de desenvolvimento em **Gustavo Henrique**. A operação atual é feita por pessoa física; o nome civil completo permanece apenas nos documentos legais preliminares que identificam o controlador/administrador. Não foram alterados dados de conta, credenciais ou registros do Supabase.


- 2026-12-01: fotos do próprio perfil deixaram de usar URLs assinadas de 5 minutos. Criada a rota `GET /api/profile-photos/[photoId]`, que verifica usuário, sessão ativa, titularidade do perfil e registro da foto antes de baixar via Storage RLS. A resposta não deve ser armazenada em cache. A rota é restrita às fotos do próprio perfil; visualização de fotos de terceiros exigirá autorização explícita por `can_view_profile_photo` antes de ser integrada à descoberta. Testes HTTP completos ainda pendentes.

- 2026-12-01: fluxo de imagens do Streamlit também foi migrado de URLs assinadas para bytes baixados pelo cliente Storage autenticado. Antes do download, fotos próprias exigem sessão ativa e caminho na pasta do usuário; fotos de descoberta revalidam `can_view_profile_photo(object_name)`. Nenhuma chave privilegiada foi adicionada.

- 2026-12-01: criada a rota `GET /api/discovery-photos?path=...` para entrega de fotos de descoberta. A cada requisição valida usuário, sessão Auth ativa, `can_view_profile_photo` (consentimento atual, publicação, estado das contas e bloqueios) e Storage RLS; responde sem cache e com 404 genérico em falhas. Arquivo `frontend/app/api/discovery-photos/route.ts`, commit `f277320`. A rota ainda não foi conectada ao componente visual de descoberta; integração visual será feita após revisão do usuário. Testes HTTP e build/lint ainda pendentes.

- 2026-12-01: validação SQL somente leitura da autorização de fotos com a sessão real da conta de teste profile89: `session_is_active() = true`, foto privada negada por `can_view_profile_photo() = false` e `discover_profile_photos()` retornou zero fotos. A consulta foi executada como `authenticated` dentro de transação revertida; nenhum dado foi alterado. profile89 continua com seis fotos privadas e uma sessão ativa. profile96 está sem fotos e sem sessão ativa. Como não há fotos públicas nem sessão ativa na segunda conta, ainda não foi possível validar um caso positivo de descoberta nem isolamento HTTP entre duas sessões.
- 2026-12-01: revisão estática confirmou que `frontend/middleware.ts` aplica `updateSession()` à rota `/api/discovery-photos` (a URL não termina em extensão de imagem), e `updateSession()` usa `getClaims()` para validar/atualizar cookies. A rota de descoberta mantém verificações próprias via `getUser()`, `session_is_active()`, `can_view_profile_photo()` e Storage RLS. Não há workflow GitHub Actions associado ao commit `fac0e134`; build, lint e testes HTTP seguem não executados.


- 2026-12-01: teste SQL controlado de consentimento de fotos, usando profile89 e sua sessão real. Dentro de uma transação revertida, uma foto foi marcada temporariamente como pública; com sessão ativa e consentimento de fotos concedido, `can_view_profile_photo()` retornou true. Em seguida, `record_profile_consent('photos', false, null)` foi chamado como `authenticated`; a mesma função passou a retornar false após a revogação. O teste incluiu asserções e terminou com ROLLBACK. Nenhuma alteração persistiu: profile89 continua com seis fotos privadas e consentimento/visibilidade originais. Isso valida a decisão de autorização SQL e a revogação; ainda não comprova entrega HTTP nem leitura de Storage por uma segunda conta.

- 2026-12-01: Advisor de segurança identificou que o wrapper público `session_is_active()` era SECURITY DEFINER. Para remover esse privilégio desnecessário sem expor `auth.sessions`, foi aplicada a migration `20261201213452_make_session_validation_wrapper_invoker`: wrapper alterado para SECURITY INVOKER e EXECUTE concedido em `private.session_is_active_impl()` somente a `authenticated` (continua negado a PUBLIC/anon; schema `private` não exposto). Teste SQL confirmou sessão válida aceita e `session_id` inexistente rejeitado após a mudança. Advisor posterior deixou de sinalizar SECURITY DEFINER executável por usuários autenticados; permanecem quatro avisos informativos RLS sem policies em tabelas internas e o aviso de proteção contra senhas vazadas desabilitada.


- 2026-12-01: matriz SQL de fotos entre duas contas concluída com sessões Auth reais e transações revertidas. Com perfil de teste temporário, consentimento concedido e uma foto temporariamente publicada, a segunda conta encontrou o perfil em `discover_profiles()`, encontrou a foto em `discover_profile_photos()`, recebeu `can_view_profile_photo() = true` e leu uma linha do objeto via Storage RLS. Após revogar o consentimento como proprietário, a segunda conta recebeu `can_view_profile_photo() = false` e zero linhas no Storage. Também foram testados bloqueios em ambos os sentidos (viewer bloqueia owner; owner bloqueia viewer): em cada caso a descoberta retornou zero, a autorização direta retornou false e Storage RLS retornou zero linhas. Todos os testes terminaram em ROLLBACK; perfil temporário, publicação e bloqueios não persistiram. Verificação posterior confirmou as seis fotos do perfil proprietário privadas e consentimento original concedido.
- 2026-12-01: revisão estática das rotas `GET /api/discovery-photos` e `GET /api/profile-photos/[photoId]`, do cliente SSR e do middleware. Ambas as rotas validam usuário com `getUser()`, sessão ativa com `session_is_active()`, fazem download com Storage RLS e retornam bytes sem cache; a rota de descoberta também verifica `can_view_profile_photo()` em cada requisição. O middleware aplica `getClaims()` à rota de descoberta. Build, lint e testes HTTP ainda não foram executados nesta revisão porque não há runtime local conectado disponível nesta etapa.

- 2026-12-01: teste SQL de sessão inválida repetido corretamente com `SET LOCAL ROLE authenticated` (a execução inicial sem troca explícita de role foi descartada como inconclusiva). Com `session_id` inexistente, `session_is_active() = false`, `account_can_write() = false`, e RLS retornou zero linhas em `people` e `profile_photos`. Transação revertida; nenhum dado alterado.
- 2026-12-01: criado `.github/workflows/frontend-ci.yml` para executar `npm ci`, ESLint, testes de compatibilidade, testes de imagem e build de produção em Node.js 22, sem segredos reais (usa apenas valores públicos fictícios durante build). Commit `20a1734`. A API de Actions ainda não retornou execução para esse commit; portanto, nenhum resultado de CI foi considerado aprovado.
- 2026-12-01: Advisor reconsultado. Segurança: quatro avisos INFO de RLS sem policies nas tabelas internas já investigadas e um WARN de proteção contra senhas vazadas desabilitada (limitação atual do plano/configuração). Performance: seis índices aparecem como não utilizados, coerente com baixo volume de dados; nenhum índice foi removido.
