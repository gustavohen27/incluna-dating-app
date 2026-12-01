# Incluna — Roadmap de implementação

Última revisão: 2026-12-01  
Branch de referência: `security/profile-photo-integration`

Este documento é a lista de acompanhamento do projeto. Marque itens como concluídos somente após evidência verificável (teste, build, revisão ou validação explícita). O backend deve permanecer independente do frontend para permitir futuros clientes Android e iOS.

## Regras de trabalho

- Priorizar segurança, privacidade e integridade dos dados antes de funcionalidades sociais.
- Supabase remoto: nenhuma alteração de DDL, migration, configuração ou dado destrutivo sem revisão e aprovação explícita do SQL/impacto.
- Toda alteração estrutural aprovada no Supabase deve ter migration versionada no GitHub.
- Não versionar segredos, `.env.local`, tokens, chaves secretas, `node_modules`, `.next` ou caches.
- Usar somente contas descartáveis de teste; verificar o estado atual antes de testes que dependam de perfil.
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
- [x] Histórico das 13 migrations remotas recuperado e commitado em `032c7e9`.

### Revisão inicial dos avisos RLS (2026-12-01)
- [x] Leitura de grants, policies e privilégios efetivos nas quatro tabelas: nenhuma delas possui privilégio SELECT direto para `anon` ou `authenticated`; as duas tabelas em `private` também não têm USAGE de schema para `anon`. `account_deletion_state` concede a `service_role` somente SELECT e UPDATE entre os privilégios verificados. `report_retention_holds` não concede acesso direto às roles de aplicação verificadas.
- [x] Confirmado que as quatro tabelas estão com RLS habilitado e sem policies. Isso é compatível com bloqueio por padrão e parece intencional para tabelas internas; não criar policies só para eliminar o aviso do Advisor.
- [ ] Revisar o caminho de acesso indireto via funções SECURITY DEFINER/triggers, principalmente para `consent_events`, `invite_config` e `account_deletion_state`, incluindo autorização, grants EXECUTE e search_path.

### Pendências
- [ ] Investigar os avisos do Supabase Advisor: RLS ativo sem políticas em `private.consent_events`, `private.invite_config`, `public.account_deletion_state` e `public.report_retention_holds`. Confirmar privilégios, exposição e caminhos legítimos de acesso; não criar políticas automaticamente.
- [ ] Avaliar os 16 avisos de otimização de políticas RLS (`auth_rls_initplan`); revisar SQL e testar antes de qualquer migration.
- [ ] Avaliar seis FKs sem índices de cobertura; verificar consultas e custo antes de criar índices.
- [ ] Avaliar o índice `report_retention_holds_active_idx` sinalizado como não utilizado; não remover sem evidência.
- [ ] Reavaliar proteção contra senhas vazadas quando houver disponibilidade no plano/configuração, sem contratar recurso pago sem necessidade.
- [ ] Completar a matriz de testes de autorização: SELECT/INSERT/UPDATE/DELETE entre contas, identidade forjada, perfis bloqueados e estados de conta.
- [ ] Completar testes de Storage: leitura pública/privada, URLs assinadas, revogação, exclusão, concorrência e acesso entre contas.
- [ ] Revisar sessões e revogação de tokens no fluxo de exclusão de conta.
- [ ] Revisar todas as funções SECURITY DEFINER, search_path, EXECUTE grants e validação de auth.uid().
- [ ] Revisar limites antiabuso, rate limiting e logs sem dados pessoais desnecessários.

### Teste RLS interrompido — corrigir antes de repetir
O script `scripts/test_account_can_write_rls_http.py` está desatualizado para o estado conhecido das contas:
- Ele fixa `capislocooficial@gmail.com` ao perfil 90 e `teste7@gmail.com` ao perfil 89.
- A consulta de leitura realizada em 2026-12-01 encontrou somente `teste7@gmail.com` com perfil 89; não encontrou registro para `capislocooficial@gmail.com`.
- A tentativa recente falhou com `AuthApiError: Invalid login credentials`.
- Não repetir tentativas nem assumir que a senha está errada. Primeiro atualizar o script para verificar a existência/identidade das contas e dos perfis de forma segura, sem IDs de perfil obsoletos; então escolher duas contas de teste válidas e confirmar o estado delas.
- O script cria likes/blocks temporários entre contas e deve manter limpeza garantida em `finally`. Revisar esse comportamento antes de executá-lo novamente.

## 2. Frontend e integração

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

1. Corrigir e atualizar o teste `test_account_can_write_rls_http.py`; não reutilizar credenciais/IDs sem validar.
2. Inspecionar grants, policies e dependências das quatro tabelas sinalizadas pelo Advisor.
3. Revisar as funções SECURITY DEFINER e políticas RLS relacionadas.
4. Priorizar testes de Storage e autorização entre contas.
5. Preparar propostas SQL/migrations para revisão explícita antes de aplicar.
6. Retomar validação completa do frontend e onboarding.
7. Só então avançar para matches e chat.

## Registro de sincronização

- 2026-12-01: commit `032c7e9` (`Restore Supabase migration history`) enviado à branch `security/profile-photo-integration`.
- As 13 migrations recuperadas já estavam aplicadas no Supabase remoto; a recuperação versionou o histórico, não reaplicou as alterações.
