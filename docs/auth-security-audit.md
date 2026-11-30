# Auditoria de segurança de autenticação e funções SQL — Incluna

Data: 30/11/2026  
Ambiente: Supabase de produção e branch `security/profile-photo-integration`.  
Escopo desta revisão: proteção de senha, cinco funções `SECURITY DEFINER` apontadas pelo Security Advisor, ACLs, uso pelas políticas RLS e chamadas pela aplicação.  
Estado: revisão somente leitura; nenhum privilégio, função, política, configuração de Auth ou dado foi alterado.

## 1. Proteção contra senhas vazadas

**Status: limitação do plano atualmente utilizado.**

O painel não permite ativar a proteção contra senhas conhecidas em vazamentos no plano atualmente utilizado, conforme verificação e informação fornecidas pelo responsável pelo projeto. Não será contratado um plano pago nem adicionada uma integração externa de verificação nesta etapa, para evitar custo e complexidade desnecessários.

Medidas e limites conhecidos:
- A tela de cadastro em `app.py` solicita senha com indicação de mínimo de 12 caracteres (`Password (12+ characters)`). Isso é uma validação/apresentação na interface e, isoladamente, não comprova uma política equivalente imposta pelo servidor Auth.
- A proteção nativa contra senhas vazadas permanece indisponível enquanto a limitação do plano persistir.
- Não foi implementado serviço externo para consultar senhas em bases de vazamentos.
- Senhas não devem ser armazenadas em texto claro, registradas em logs ou incluídas em documentação, scripts e relatórios.
- Não foi feita alteração na configuração de Auth durante esta revisão.

Ações de baixo custo recomendadas:
1. Confirmar, no painel Auth, qual política de comprimento e complexidade é efetivamente imposta pelo servidor, sem confundir isso com o texto da interface.
2. Manter mensagens genéricas de erro de login/cadastro e evitar registrar credenciais.
3. Considerar MFA quando houver necessidade e suporte operacional, sem tornar isso pré-requisito para esta etapa.
4. Reavaliar a proteção nativa contra senhas vazadas somente quando o plano permitir sem comprometer o orçamento.

## 2. Revisão das funções SECURITY DEFINER

O Security Advisor apontou cinco funções no schema `public`. A consulta de produção confirmou que todas:
- pertencem ao papel `postgres`;
- são `SECURITY DEFINER`;
- fixam `search_path` em `pg_catalog, public`;
- têm EXECUTE concedido a `authenticated`;
- não têm EXECUTE concedido diretamente a `anon` e não incluem concessão a `PUBLIC` na ACL observada.

O schema `public` tem USAGE para `anon` e `authenticated`; portanto, funções com EXECUTE para `authenticated` são alcançáveis por RPC autenticada. A existência de uma concessão para `authenticated` não deve ser tratada automaticamente como vulnerabilidade: é necessário confirmar a finalidade, os dados retornados e os controles internos de cada função.

### 2.1 `public.account_can_write()`

**Uso confirmado:** helper chamado por políticas RLS de INSERT, UPDATE e DELETE em `people`, `profile_photos`, `likes`, `blocks` e `storage.objects`.

**Comportamento observado:** retorna verdadeiro somente quando `auth.uid()` não é nulo e existe uma linha de `account_deletion_state` para o próprio usuário com estado `active`.

**Avaliação preliminar:** a execução por `authenticated` é necessária para que as políticas RLS que invocam a função possam avaliá-la. Revogar EXECUTE sem substituir o mecanismo pode quebrar operações legítimas. A chamada RPC direta revela apenas o resultado booleano da própria sessão, mas a exposição como endpoint não parece necessária para a interface.

**Decisão:** manter privilégios nesta etapa. Avaliar uma alternativa que preserve a execução pelas políticas sem expor desnecessariamente um RPC direto; não revogar EXECUTE antes de testar o comportamento RLS real.

### 2.2 `public.can_view_profile_photo(text)`

**Uso confirmado:** função de autorização usada pelas políticas de leitura do Storage para fotos.

**Comportamento observado:** exige sessão autenticada e conta visualizadora ativa; só retorna verdadeiro para foto pública cujo caminho corresponde ao UUID do proprietário ativo, e nega acesso quando há bloqueio entre as pessoas.

**Avaliação preliminar:** a chamada pela política de Storage é parte do controle de acesso. A concessão direta a `authenticated` também permite testar a função por RPC com um caminho arbitrário, produzindo um resultado booleano. Isso cria uma superfície de consulta que não parece necessária ao cliente, embora a função não retorne o conteúdo da foto nem dados de perfil.

**Decisão:** não revogar ainda, pois isso pode afetar a política do Storage. Avaliar encapsulamento em schema não exposto ou outro desenho compatível com a política, seguido de teste HTTP real de leitura de fotos.

### 2.3 `public.discover_profiles()`

**Uso confirmado:** RPC chamada diretamente pela aplicação em `db.py`.

**Comportamento observado:** retorna uma projeção explícita de campos públicos, não o objeto completo do perfil. Exige visualizador autenticado com conta ativa, exclui o próprio usuário, exige proprietário ativo e respeita bloqueios recíprocos.

**Avaliação preliminar:** é um endpoint intencional da aplicação. A projeção explícita e as verificações internas limitam o retorno, mas, por ser `SECURITY DEFINER`, deve permanecer sob testes de regressão sempre que campos ou regras forem alterados.

**Decisão:** manter como RPC autenticada intencional; não conceder acesso a `anon`.

### 2.4 `public.discover_profile_photos()`

**Uso confirmado:** RPC chamada diretamente pela aplicação em `db.py`.

**Comportamento observado:** deriva os perfis elegíveis de `discover_profiles()`, retorna apenas caminhos de fotos públicas, exige proprietário ativo e valida que o primeiro segmento do caminho corresponde ao UUID do proprietário.

**Avaliação preliminar:** é um endpoint intencional de descoberta. O retorno são caminhos, não bytes nem URLs assinadas. O Storage continua responsável por autorizar a leitura efetiva.

**Decisão:** manter como RPC autenticada intencional; não conceder acesso a `anon`.

### 2.5 `public.hidden_ids()`

**Uso confirmado:** RPC chamada diretamente pela aplicação em `db.py` para ocultar perfis bloqueados em ambas as direções.

**Comportamento observado:** retorna IDs de perfil relacionados a bloqueios em que o usuário atual é uma das partes. A consulta é limitada a `auth.uid()`, mas a função não verifica explicitamente se a conta está ativa.

**Avaliação preliminar:** a função expõe somente IDs relacionados aos próprios bloqueios, não nomes ou dados de perfil. Ainda assim, falta a verificação explícita do estado `active`, diferentemente das RPCs de descoberta. Deve ser avaliado se uma conta em estado `deleting` deve receber conjunto vazio ou erro.

**Decisão:** manter sem alteração por enquanto. Incluir a verificação de estado ativo em uma correção futura, após teste de comportamento da interface e da exclusão.

## 3. Resultado e próximos passos

Nenhuma das cinco funções teve privilégios revogados ou código alterado. Não foi feita migração nem deploy.

A revisão indica que os cinco avisos do Advisor não devem ser corrigidos em lote:
- três funções são RPCs deliberadas da aplicação (`discover_profiles`, `discover_profile_photos`, `hidden_ids`);
- duas são helpers usados por políticas RLS/Storage (`account_can_write`, `can_view_profile_photo`) e exigem cuidado especial antes de alterar permissões.

Próximas verificações recomendadas:
1. Executar testes HTTP autenticados para cada RPC deliberada, confirmando que só retorna dados da sessão e campos autorizados.
2. Confirmar por HTTP que chamadas sem sessão não executam essas funções.
3. Testar o efeito de uma conta em estado `deleting` sobre `hidden_ids()`.
4. Avaliar um desenho para os dois helpers que preserve RLS/Storage e reduza a exposição como RPC direta.
5. Confirmar a política de senha efetivamente aplicada no Auth Dashboard.

## 4. Limitações desta revisão

- A auditoria de funções foi baseada nas definições SQL, ACLs, políticas RLS e chamadas identificadas em `app.py` e `db.py`.
- Não foi executado nesta etapa um teste HTTP específico para as cinco funções.
- Não foi testado se a proteção contra senhas vazadas pode ser habilitada em outro plano; foi registrada a indisponibilidade no plano atualmente utilizado conforme informação do responsável pelo projeto.
- A revisão não constitui pentest externo nem certificação integral de segurança.

## 5. Verificações SQL preliminares das três RPCs — 30/11/2026

**Status: verificações de lógica SQL concluídas parcialmente; testes HTTP autenticados ainda pendentes.**

Foram feitas consultas somente de leitura no banco de produção, sem alterar dados, funções, permissões ou políticas.

### 5.1 Sessão autenticada simulada

Foi configurada a claim `request.jwt.claim.sub` com o UUID de uma conta de teste existente (`teste7@gmail.com`), cujo estado consultado era `active`. A conta não teve fotos, perfil ou outros dados alterados.

Resultados:
- `discover_profiles()`: 0 linhas.
- `discover_profile_photos()`: 0 linhas.
- `hidden_ids()`: 0 linhas.
- Projeções vazias: 0.
- Caminhos de fotos com primeiro segmento diferente do UUID do proprietário: 0.

Contexto importante: a conta de teste não tinha campos de perfil com visibilidade pública; por isso, os resultados vazios não demonstram, por si só, que o retorno positivo das RPCs esteja correto. A consulta também encontrou uma foto marcada como pública, mas a função de fotos depende primeiro de um perfil elegível em `discover_profiles()`.

### 5.2 Claim sem usuário

Com `auth.uid()` nulo, as três funções retornaram zero linhas na consulta SQL:
- `discover_profiles()`: 0.
- `discover_profile_photos()`: 0.
- `hidden_ids()`: 0.

Isso confirma o comportamento lógico observado com claim ausente, mas não substitui uma chamada HTTP anônima ao endpoint PostgREST nem comprova a resposta HTTP/negação por ACL.

### 5.3 Limitações e próximos testes

O conector executa SQL com uma conexão privilegiada; definir a claim simula o valor lido por `auth.uid()`, mas não reproduz integralmente a role `authenticated`, o JWT validado pelo PostgREST, as permissões REST ou a avaliação real de RLS. Portanto, estes resultados **não devem ser descritos como testes HTTP autenticados**.

Ainda pendente:
1. Testar as três RPCs via HTTP/PostgREST com JWT real de uma conta de teste que tenha campos públicos e bloqueios configurados.
2. Testar chamadas HTTP sem JWT e confirmar a negação apropriada.
3. Testar `hidden_ids()` para conta em estado `deleting`. A definição atual não contém verificação explícita de `account_deletion_state.status = 'active'`; a correção deve ser avaliada e testada antes de qualquer alteração.
4. Testar a RPC de fotos com perfis públicos e validar que o Storage continua negando caminhos não autorizados.

**Nenhuma alteração de banco, ACL, função, policy ou configuração Auth foi realizada nesta etapa.**

## 6. Preparação do teste HTTP de descoberta — 30/11/2026

Foi criada a rotina local `scripts/test_discovery_http.py` para testar as três RPCs pela API HTTP real do Supabase, usando a conta visitante `gustavohenrique55546@gmail.com` e o perfil público de teste 90 pertencente a `capislocooficial@gmail.com`.

### 6.1 Estado confirmado antes do teste

Consultas somente de leitura confirmaram:
- Conta visitante: estado `active`, sem perfil, sem fotos e sem bloqueios.
- Perfil alvo 90: estado do proprietário `active`, sem fotos e sem bloqueios.
- Campos explicitamente públicos do perfil 90: idade e cidade.
- Campos privados relevantes (nome, gênero, MBTI e outros) permanecem privados.

### 6.2 Resultado da simulação SQL com a identidade visitante

Com a claim `request.jwt.claim.sub` definida para a conta visitante, as funções retornaram:
- `discover_profiles()`: uma linha, perfil 90, projeção `{"Age":25,"City":"Paris"}`.
- `discover_profile_photos()`: nenhuma linha, conforme esperado porque o perfil 90 não possui fotos.
- `hidden_ids()`: nenhuma linha, conforme esperado porque a conta visitante não possui bloqueios.

A projeção não incluiu nome, gênero, MBTI ou outros campos privados. Essa execução continua sendo uma simulação via conexão SQL privilegiada, não um teste HTTP.

### 6.3 Script HTTP local

O script `scripts/test_discovery_http.py`:
- solicita URL e publishable key localmente; a chave é digitada sem eco;
- solicita a senha da conta visitante com `getpass`, sem exibir, salvar ou registrar senha/token;
- autentica via Supabase Auth e usa o JWT real para chamar PostgREST;
- exige negação HTTP 401/403 para as três RPCs sem JWT;
- exige que a sessão visitante encontre exatamente o perfil 90 com somente `Age` e `City`;
- confirma que a RPC de fotos e `hidden_ids` retornam listas vazias;
- não executa INSERT, UPDATE ou DELETE.

**Estado:** script criado e commitado na branch `security/profile-photo-integration`, mas ainda não executado no computador local do responsável. Portanto, o teste HTTP real permanece pendente. Não foram alterados dados, funções, policies, ACLs ou configurações de produção nesta etapa.

Execução local:
```bash
python scripts/test_discovery_http.py
```


## 7. Resultado dos testes HTTP reais de descoberta — 30/11/2026

**Status: aprovado.** O responsável executou localmente `python scripts/test_discovery_http.py` no ambiente de desenvolvimento, usando a URL de produção do Supabase, uma publishable key e a conta visitante `gustavohenrique55546@gmail.com`. A senha e o JWT foram digitados/gerados localmente e não foram compartilhados.

Resultados observados no terminal:

| Verificação | Resultado |
|---|---|
| Chamada anônima a `discover_profiles()` | HTTP 401 — negada |
| Chamada anônima a `discover_profile_photos()` | HTTP 401 — negada |
| Chamada anônima a `hidden_ids()` | HTTP 401 — negada |
| Descoberta autenticada | Retornou o perfil 90 com somente `Age` e `City` |
| Descoberta autenticada de fotos | Lista vazia, conforme esperado: o perfil 90 não possui fotos |
| `hidden_ids()` autenticada | Lista vazia, conforme esperado: a conta visitante não possui bloqueios |

O script terminou com `ALL HTTP DISCOVERY TESTS PASSED`.

### 7.1 O que este teste comprova

- As três RPCs não aceitaram chamadas anônimas no endpoint HTTP testado.
- Uma sessão autenticada real conseguiu executar as três RPCs.
- A descoberta de perfis retornou o perfil de teste esperado e somente os dois campos públicos previamente configurados.
- As respostas vazias de fotos e bloqueios corresponderam ao estado conhecido das contas de teste.

### 7.2 Limitações restantes

- O teste cobriu um perfil público com dois campos públicos; não substitui uma matriz completa de testes para todas as combinações de visibilidade.
- Como o perfil 90 não possui fotos e a conta visitante não possui bloqueios, este teste não comprova os cenários positivos de descoberta de fotos nem a filtragem de bloqueios. Esses casos exigem dados de teste apropriados e uma execução específica.
- Não foi testado aqui o comportamento de `hidden_ids()` para uma conta em estado `deleting`.
- Este resultado não altera a decisão anterior de não revogar em lote EXECUTE das cinco funções SECURITY DEFINER.

**Integridade:** conforme saída do script, nenhuma linha do banco, dado de perfil, foto ou configuração de conta foi modificada. Nenhuma alteração de produção foi realizada durante o teste.


## 8. Consent ledger — migration and transactional verification (30/11/2026)

**Migration applied:** `20261130152249_incluna_consent_ledger_and_signup_validation`.

Objects created:
- `private.consent_events`, with RLS enabled and no client policies or direct client table grants.
- `public.incluna_before_user_created(jsonb)`, intended for the Supabase Before User Created Auth Hook.
- `private.capture_signup_consent_events()` and its trigger on `auth.users`.
- `public.record_profile_consent(text, boolean, text)`, which records independent consent decisions for gender, interested-in and religion. Revocation removes the corresponding profile key and visibility key.

### 8.1 Transactional SQL test

A rollback-only SQL test was added at `tests/sql/test_consent_ledger_transaction.sql` and executed against production using the disposable profile-free test account `gustavohenrique55546@gmail.com`. The first run found a fixture issue with the required deletion timestamp; after correction and expansion to all three optional fields, the full test completed successfully.

Scenarios covered and passed:
- Valid mandatory signup declarations accepted by the hook function.
- Missing Terms acceptance rejected by the hook function.
- Granting gender consent records a grant event.
- Revoking gender consent removes the profile value and visibility setting and records a revoke event.
- Unsupported consent type rejected.
- Account in `deleting` state rejected by the consent RPC.

The first execution exposed a test-fixture issue: the account deletion-state check requires `deletion_started_at` when status is `deleting`. The test fixture was corrected and rerun successfully.

After rollback, a separate read-only query confirmed:
- no test profile persisted;
- zero consent events persisted;
- the test account remained `active`.

**Limitations:** this is a SQL-level transactional test using the privileged database connection and a simulated `auth.uid()` claim. It does not prove HTTP/PostgREST authorization, actual Auth Hook activation, a real signup, or real user-session behavior. The signup trigger's event capture has not yet been exercised through an actual Auth signup.

### 8.2 Advisor finding introduced by this migration

The Security Advisor now reports `public.record_profile_consent(text, boolean, text)` as an additional authenticated SECURITY DEFINER RPC. Its body checks `auth.uid()` and active-account state and only targets the caller's own profile, but the warning is valid because the function is callable through the exposed public schema.

Do not dismiss this finding. Before the UI calls this RPC in production, redesign it to avoid an exposed SECURITY DEFINER endpoint while preserving the private ledger and owner-only writes. A candidate is an invoker-rights RPC with narrowly scoped schema/table grants and an RLS INSERT policy on the private ledger; this must be reviewed against the actual PostgREST role and tested before deployment.

The other Advisor findings remain as previously documented:
- private tables with RLS and no client policies are intentional;
- the five pre-existing SECURITY DEFINER functions need separate compatibility analysis;
- leaked-password protection remains unavailable under the current plan as previously reported.

### 8.3 Still pending — do not treat consent implementation as complete

1. The responsible user confirmed that the Before User Created Hook was activated in Supabase Authentication → Hooks. The negative HTTP tests below confirm that the hook is executing.
2. Still pending: test a valid signup over HTTP, verify metadata capture in the consent ledger, email-confirmation response, and duplicate/retry behavior.
3. Replace grouped sensitive-data consent in onboarding with independent optional consent.
4. Ensure unconsented gender, interested-in and religion values are not persisted.
5. Test grant/revoke behavior for all three fields through a real authenticated JWT and verify cross-account isolation.
6. Integrate photo consent with upload and implement revocation that removes Storage objects and database metadata safely.
7. Integrate consent history with account deletion and verify cascade behavior.
8. Re-run Security Advisor after fixing the new SECURITY DEFINER finding and document any intentional residual findings.


### 8.4 Consent RPC hardening applied and verified (30/11/2026)

After explicit approval, migration `20261130153126_harden_consent_rpc_private_definer` was applied to production.

- `public.record_profile_consent(text, boolean, text)` is now `SECURITY INVOKER`.
- Privileged implementation moved to `private.record_profile_consent(text, boolean, text)`, owned by `postgres`, with fixed search path `pg_catalog, private`.
- The private function validates `auth.uid()`, active-account state, allowed consent type, profile ownership, field value and version; revocation removes the profile field and matching visibility key.
- Direct execution privileges: authenticated may execute the public wrapper and private implementation; anon and PUBLIC may execute neither. Authenticated has USAGE on the private schema; anon does not.
- The private function is not reported by Security Advisor as an exposed-schema SECURITY DEFINER endpoint.

**Post-migration tests:** the full rollback-only SQL test suite was rerun successfully for all mandatory declarations and all three optional consent categories. Post-rollback verification confirmed no profile or consent events persisted and the test account remained active.

**Security Advisor after migration:** the authenticated SECURITY DEFINER warning count decreased from 6 to 5. The new `record_profile_consent` warning is gone. The five pre-existing public functions remain:
`account_can_write()`, `can_view_profile_photo(text)`, `discover_profile_photos()`, `discover_profiles()`, and `hidden_ids()`.
The four RLS-enabled/no-policy INFO findings and the leaked-password-protection warning remain unchanged.

Applied SQL is archived at:
`supabase/manual_sql/20261130_harden_consent_rpc_private_definer.sql`.

### 8.5 Remaining verification

- A SQL-level test with a simulated `auth.uid()` claim is not an HTTP/PostgREST test using a real user JWT. A real HTTP test of the public wrapper and direct private-schema RPC denial is still required.
- Confirm the project's Data API exposed-schema configuration continues to exclude `private`. Security Advisor did not report the private function as an exposed endpoint, but this configuration should be checked in the dashboard before release.
- Auth Hook activation, negative HTTP validation, valid HTTP signup, consent-ledger capture, account cleanup and FK cascade verification passed (sections 8.6–8.8).


### 8.6 Before User Created Hook — negative HTTP tests (30/11/2026)

**Status: passed.** The user ran `python scripts/test_signup_hook_http.py` locally against the production Supabase project, using the project URL and publishable key. The key was entered locally and was not shared.

The script sent three signup requests, each missing one mandatory declaration:

| Scenario | Observed result |
|---|---|
| `adult_declaration` absent/false | HTTP 400 — rejected |
| `terms_accepted` absent/false | HTTP 400 — rejected |
| `privacy_accepted` absent/false | HTTP 400 — rejected |

Terminal result: `ALL NEGATIVE SIGNUP HOOK TESTS PASSED`.

The script reported that no valid account was created and no confirmation email was requested. These results provide HTTP-level evidence that the activated Before User Created Hook rejects each missing mandatory declaration independently.

**Not yet proven:** this negative test does not demonstrate that a valid signup is accepted, that the `auth.users` trigger captures the three consent events, or that email confirmation and duplicate/retry behavior work correctly. Those positive-path checks remain pending. No valid test account was created by this run.


### 8.7 Before User Created Hook — positive HTTP signup and ledger capture (30/11/2026)

**Status: valid signup, consent capture, cleanup and cascade verification passed.**

The user ran `python scripts/test_signup_hook_positive_http.py` locally against production. Supabase returned HTTP 200 and Auth user ID `0046b5a3-9b52-4fd2-9f66-1b4b50dd3277` for the test email `wacok32610@jobkeeping.com`.

A read-only production SQL query then confirmed:
- the Auth user exists and is email-confirmed;
- account deletion state is `active`;
- no profile was created;
- exactly three consent ledger events exist for this user;
- all three events have `granted = true`, `source = 'signup'`, and policy version `2026-11-draft-5`;
- event types are `adult_declaration`, `terms`, and `privacy`.

This verifies the positive HTTP signup path and the `auth.users` trigger's capture of the three mandatory declarations. The account has no profile or photo data.

A dedicated cleanup script was added at `scripts/cleanup_signup_hook_test_account.py`. It is pinned to this exact test email and UUID, requires a successful password login matching both identifiers, and then requires the operator to type `EXCLUIR` before calling the existing `delete-account` Edge Function. Cleanup was executed successfully through the existing `delete-account` Edge Function; post-deletion database verification is recorded in section 8.8.

**Current result:** all three negative HTTP cases passed; the valid signup passed; the three ledger events were confirmed; cleanup and cascade verification also passed.


### 8.8 Test-account cleanup and consent-ledger cascade verification (30/11/2026)

**Status: passed.** The user ran `python scripts/cleanup_signup_hook_test_account.py` locally. The script authenticated with the test account, verified the exact expected email and UUID, required the explicit `EXCLUIR` confirmation, and invoked the existing `delete-account` Edge Function. The terminal returned `PASS: delete-account confirmed deletion of the test account.` No password, JWT, publishable key or service-role secret was shared in chat.

A separate read-only SQL query against production then checked the exact UUID `0046b5a3-9b52-4fd2-9f66-1b4b50dd3277` and returned zero rows in every checked location:

| Data source | Remaining rows |
|---|---:|
| `auth.users` | 0 |
| `private.consent_events` | 0 |
| `public.account_deletion_state` | 0 |
| `public.people` | 0 |

This confirms that the Auth user was deleted and that the consent ledger's `ON DELETE CASCADE` removed all three signup consent events. The account had no profile or photos before deletion, so this test does not independently exercise photo/object cleanup.

**Conclusion for the signup-hook sequence:** negative HTTP validation (3/3), valid HTTP signup (1/1), mandatory consent capture (3 events), account deletion and consent-ledger cascade all passed. No test account or consent event from this sequence remains in production.


### 8.9 Independent optional profile consent flow — implementation status (30/11/2026)

**Code implemented; local automated unit tests, Streamlit refusal smoke test, and authenticated HTTP consent RPC integration passed (30/11/2026).** The onboarding no longer requires one grouped sensitive-data checkbox. It presents separate optional decisions for Gender, Interested in, and Religion. Declining one decision removes only that field from the profile payload; the other fields remain independent. A granted decision requires a concrete value other than "Don't know".

`db.save_person()` now enforces this rule before inserting the profile, so unconsented values are removed even if a caller bypasses the Streamlit form. After profile creation it invokes the authenticated `record_profile_consent` RPC separately for each category, recording both grants and refusals. If a later RPC fails, the code attempts compensating revocations for RPCs already attempted, removes uploaded objects, and deletes the new profile. These are separate HTTP/database transactions, not one atomic transaction; cleanup is best-effort and logs failures for operator investigation.

The Privacy Policy draft now describes the separate optional decisions and removal on revocation. `TERMS_VERSION` was incremented to `2026-11-draft-6` so new profile consent records are versioned against the revised text. This remains a draft and is not publication-ready.

A new test module, `tests/test_profile_consents.py`, covers:
- independent grant/refusal decisions;
- removal of denied values before profile insertion;
- rejection of unknown consent categories and invalid/missing values;
- compensating rollback after a partial RPC failure.

**Local automated test results (30/11/2026): passed.** The user executed the focused module with `python -m unittest tests.test_profile_consents -v`: 6 tests passed. The complete test discovery required an explicit tests directory because the repository does not contain `tests/__init__.py` or a unittest configuration at the root. The user then executed `python -m unittest discover -s tests -p "test*.py" -v`: **47 tests passed, 0 failures, 0 errors** (0.669 seconds). Streamlit emitted its standard `missing ScriptRunContext` / session-state warnings during one unit test; the test passed, and the warnings are expected when Streamlit code is exercised outside `streamlit run`.

**Still pending:** Streamlit onboarding smoke test and authenticated HTTP integration of profile creation plus consent ledger. Do not mark the implementation as fully end-to-end verified until these run. Existing SQL smoke tests for the underlying RPC grant/revoke behavior were completed during the earlier RPC hardening work; they do not replace the new end-to-end tests.

Two local scripts were added for the real HTTP/application integration sequence:
- `scripts/test_profile_consent_http.py` authenticates as the existing disposable profile-free test account (`gustavohenrique55546@gmail.com`, UUID `4b8a969e-2846-49c6-bdfd-df094de65fb8`), invokes the actual `db.save_person()` application function using that user's Supabase session, and checks that granted Gender and Religion values persist while declined Interested in is absent. It deliberately leaves the test profile in place so the private consent ledger can be checked through a separate read-only SQL query.
- `scripts/cleanup_profile_consent_test_account.py` is pinned to that exact test account and removes it through the existing authenticated `delete-account` Edge Function after ledger verification. It requires the operator to type `EXCLUIR`; it uses only the publishable key and the test user's JWT.

Before running the integration script, the account was checked read-only in production on 30/11/2026: it was `active`, had no profile, and had zero consent ledger events. Recheck its state if the test is delayed or if any other operation uses the account. Neither script has been executed yet.

#### 8.9.1 Streamlit refusal smoke test — passed

The user completed the onboarding flow in Streamlit using the existing test account `gustavohenrique55546@gmail.com`, creating profile ID 96 while leaving all three optional decisions unchecked. A read-only production query confirmed:
- the three optional profile keys (`Gender`, `Interested in`, and `Religion`) were absent;
- exactly three ledger events were recorded, one per category;
- all three events had `granted = false` and `source = 'profile_management'`.

This verifies the actual onboarding UI refusal path through profile persistence and ledger capture. The profile was intentionally retained and must not be overwritten or deleted as part of subsequent tests.

#### 8.9.2 Authenticated HTTP RPC grant/refusal test — passed

The user executed `scripts/test_profile_consent_existing_account_http.py` locally with a real authenticated Supabase session for `capislocooficial@gmail.com` (UUID `e49bb209-43a3-4dba-9457-bd0f579f1e3c`, profile ID 90). The script temporarily added concrete test values, then called the public invoker-rights consent RPC for Gender (grant), Interested in (refusal), and Religion (grant).

The script subsequently revoked all three temporary decisions and restored the exact original profile `data` and `visibility` JSON. The terminal reported that all three decisions passed, exact profile restoration passed, and the authenticated integration test completed.

A read-only production SQL query confirmed the six corresponding ledger events:
- Gender granted, then revoked;
- Interested in refused, then explicitly revoked;
- Religion granted, then revoked.

The two grant events carry policy version `2026-11-draft-6`; refusal/revocation events have a null policy version, as expected. All six events have source `profile_management`. A separate read-only query confirmed profile 90 still contains its original values (Gender `man`, Interested in `woman`, and Religion `Don't know`) and original visibility settings. No account or profile was deleted.

**Scope and limitations:** this verifies the consent RPC with a real authenticated JWT and proves the three categories can be handled independently. It does not test a dedicated profile-management UI, which has not yet been implemented. It also does not test cross-account attempts or concurrent profile edits during the temporary update/restore sequence. The original profile-creation HTTP script remains unused and must not be run against this account because it already has a profile.

**Updated status:** refusal was verified through the real Streamlit onboarding flow; grant/refusal RPC behavior was verified through an authenticated HTTP session; original profile data and visibility were restored. Photo consent remains outside this ledger and unchanged.


#### 8.9.3 Isolamento entre contas — teste HTTP autenticado (30/11/2026)

**Status: aprovado.** O usuário executou localmente `scripts/test_profile_consent_isolation_http.py` com uma sessão HTTP autenticada real da conta visitante `teste7@gmail.com` (UUID `db7d3a1d-2961-4828-a925-846de0936a6a`, perfil próprio 89), tentando acessar o perfil 90 pertencente a `capislocooficial@gmail.com` (UUID `e49bb209-43a3-4dba-9457-bd0f579f1e3c`).

Resultados observados no terminal:
- leitura do próprio perfil: permitida;
- SELECT cross-account do perfil 90: nenhuma linha retornada;
- UPDATE cross-account do perfil 90: negado, com zero linhas afetadas;
- o script confirmou que nenhum dado de perfil foi alterado.

Uma consulta SQL somente de leitura posterior confirmou que o perfil 90 continua presente com os valores originais conhecidos de `data` e `visibility`. Nenhuma alteração foi feita no banco durante esta verificação.

**O que este teste comprova:** usando JWT real via HTTP/PostgREST, a conta visitante consegue ler seu próprio perfil, mas não consegue ler nem atualizar o perfil de outra conta. Isso valida o isolamento de leitura e escrita entre essas duas contas para a tabela `people` nos caminhos testados.

**Limitações:** o teste cobre duas contas e a tabela `people`; não é uma auditoria de todas as tabelas, RPCs ou objetos do Storage. Também não testa concorrência entre edição de perfil e gravação de consentimento.



#### 8.10 Atualização atômica de visibilidade do perfil (30/11/2026)

**Status da implantação: aplicado em produção.** Foram criadas as RPCs `private.update_my_visibility(jsonb)` e `public.update_my_visibility(jsonb)`. A função pública é `SECURITY INVOKER`; a função privada executa a operação protegida com `SECURITY DEFINER`, exige usuário autenticado e conta ativa, bloqueia a linha do próprio perfil com `FOR UPDATE`, valida os IDs e valores recebidos e aplica merge JSONB atômico em vez de substituir o objeto inteiro.

Para Gender, Interested in e Religion, a publicação (`public`) exige que o evento de consentimento mais recente esteja concedido e que exista um valor concreto no perfil. A configuração `private` continua permitida mesmo sem consentimento. O bloqueio da mesma linha usado por `private.record_profile_consent` serializa a atualização de visibilidade com a revogação de consentimento: se a revogação ocorrer primeiro, a tentativa posterior de publicar é rejeitada; se a publicação ocorrer primeiro, a revogação subsequente remove a visibilidade.

**Permissões verificadas em produção:** função privada com owner `postgres`, `search_path=pg_catalog, private`, EXECUTE apenas para `authenticated`; função pública invoker com `search_path=pg_catalog`, EXECUTE apenas para `authenticated`. As roles `anon` e `PUBLIC` não têm EXECUTE.

**Verificação SQL transacional com claims simuladas:** passou em transação revertida (ROLLBACK), usando o perfil de teste 90:
- alteração de uma chave preservou as chaves não relacionadas;
- configuração privada de Gender foi aceita sem consentimento concedido;
- tentativa de publicar Gender com último evento de consentimento recusado foi rejeitada;
- valor de visibilidade inválido foi rejeitado;
- ID de campo desconhecido foi rejeitado;
- nenhuma alteração foi persistida após o ROLLBACK.

**Código do aplicativo:** `db.save_my_visibility()` agora compara o formulário com o estado atual e envia somente as chaves efetivamente alteradas à nova RPC. Isso evita reenviar escolhas antigas de um formulário aberto antes de uma revogação. O banco continua sendo a autoridade final para validar o consentimento.

**Teste HTTP concorrente — aprovado (30/11/2026):** o usuário executou localmente `scripts/test_visibility_concurrency_http.py` com JWT real da conta `capislocooficial@gmail.com` (perfil 90). Resultados observados no terminal:

- tentativa de tornar Gender público sem consentimento mais recente concedido: recusada;
- atualização simultânea de `basics.city` para privado e `personality.mbti` para público: ambas persistiram;
- merge de chaves JSON independentes: aprovado, sem perda de atualização;
- valores originais de visibilidade das duas chaves: restaurados exatamente.

O script concluiu com sucesso e não alterou outros campos. A conta e o perfil foram preservados.

**Conclusão dos testes desta seção:** os 54 testes automatizados locais passaram (0 falhas e 0 erros). O teste HTTP concorrente com JWT real também passou. A combinação valida a atualização atômica de chaves independentes e a rejeição de publicação de campo opcional após recusa de consentimento, nos cenários testados.

**Limitações restantes:** a proteção cobre a escrita de visibilidade por esta RPC e a revogação pela RPC de consentimento; futuros fluxos de edição de `people.data` também deverão usar atualizações atômicas e respeitar o ledger. Ainda é necessário avaliar os demais caminhos que escrevem em `people.data`, para evitar que payloads antigos reintroduzam campos cujo consentimento foi revogado.


#### 8.11 Revisão dos caminhos de escrita de `people.data` (30/11/2026)

**Status: revisão estática do código concluída; nenhuma alteração de banco ou aplicação necessária nesta etapa.**

Foram revisados `db.py`, `app.py` e as definições SQL versionadas das RPCs de consentimento e visibilidade.

Caminhos identificados:
- `db.save_person()` é o único caminho da aplicação encontrado que cria `people.data`. Ele faz INSERT durante o onboarding, remove Gender/Interested in/Religion quando a decisão correspondente não foi concedida e só é chamado quando `get_my_profile()` não encontra perfil.
- `private.record_profile_consent()` é o único caminho SQL identificado que altera `people.data` depois da criação. Ele só remove o campo opcional correspondente quando o usuário recusa/revoga; não aceita payload arbitrário nem adiciona valores.
- `private.update_my_visibility()` altera somente a coluna `visibility`; não escreve em `people.data`.
- Não foi encontrada uma tela ou função de edição de dados do perfil que faça UPDATE de `people.data`. A interface atual edita configurações de visibilidade e privacidade de fotos, não os valores do perfil.
- A exclusão do perfil durante rollback de onboarding é um DELETE, não uma escrita que possa reintroduzir dados.

**Conclusão:** no código atualmente versionado, não há um fluxo de edição de `people.data` que possa reenviar um payload antigo e restaurar um campo cujo consentimento foi revogado. A proteção atômica existente cobre a RPC de visibilidade e a revogação. Esta conclusão é uma revisão estática dos arquivos e funções encontrados; não é uma prova de ausência de writers externos, SQL executado manualmente ou código ainda não versionado.

**Regra para a futura edição de perfil:** não implementar UPDATE genérico com substituição integral do JSONB. Criar uma RPC de atualização parcial que bloqueie a linha com `FOR UPDATE`, valide os campos permitidos e consulte o evento mais recente de consentimento antes de persistir Gender, Interested in ou Religion. A atualização de um campo opcional deve compartilhar o mesmo bloqueio de linha usado pela revogação, para evitar corrida entre edição e retirada do consentimento. Campos não relacionados devem ser preservados por merge atômico. Antes de qualquer DDL, revisar o SQL proposto e obter aprovação explícita.



#### 8.12 Revisão das funções SECURITY DEFINER expostas (30/11/2026)

**Estado observado diretamente no banco de produção:** as cinco funções apontadas pelo Security Advisor continuam no schema `public`, com owner `postgres`, `SECURITY DEFINER`, `search_path = pg_catalog, public` e EXECUTE concedido a `authenticated` (sem concessão a `anon` ou `PUBLIC`). O Advisor atual ainda reporta cinco avisos `authenticated_security_definer_function_executable`. A proteção contra senhas vazadas também continua desativada por limitação do plano; não é parte desta revisão.

**Dependências e uso legítimo encontrados:**

- `public.account_can_write()`: verifica `auth.uid()` e estado `active` em `account_deletion_state`. É chamada por políticas RLS de INSERT/UPDATE/DELETE em `people`, `likes`, `blocks`, `profile_photos` e `storage.objects`. Não se deve simplesmente revogar EXECUTE: isso pode quebrar as políticas. A chamada direta via RPC expõe apenas um booleano, mas o helper não precisa ser um endpoint público.
- `public.can_view_profile_photo(text)`: é usada pela policy Storage `read published profile photos`. A função verifica estado ativo do visitante e proprietário, publicação da foto, prefixo do caminho e bloqueios em qualquer direção. Não revogar EXECUTE nem mudar sua lógica sem testes HTTP reais de leitura Storage.
- `public.discover_profiles()`: é chamada pela aplicação via RPC. Retorna uma projeção limitada aos campos explicitamente públicos e filtra contas inativas, o próprio perfil e bloqueios recíprocos. É uma API intencional; não remover nem alterar o formato de retorno.
- `public.discover_profile_photos()`: também é chamada pela aplicação via RPC. Retorna somente caminhos de fotos públicas de perfis elegíveis e contas ativas. É uma API intencional; preservar formato e filtros.
- `public.hidden_ids()`: é chamada pela aplicação via RPC e retorna IDs bloqueados pelo usuário ou de usuários que o bloquearam. A tabela `blocks` tem policy SELECT que permite ao usuário ver apenas os próprios bloqueios; portanto, a função SECURITY DEFINER é necessária para obter também bloqueios recebidos. **Ponto de melhoria confirmado:** ao contrário das funções de descoberta, não verifica que a conta atual esteja em estado `active`. Não parece expor dados de perfil, mas deve retornar conjunto vazio para sessão ausente/inativa para manter coerência com o restante do modelo.

**Abordagem recomendada para reduzir a superfície de privilégio sem quebrar APIs:**

1. Para os cinco nomes públicos, manter wrappers `SECURITY INVOKER` no schema `public` e transferir o trabalho privilegiado para implementações `SECURITY DEFINER` no schema não exposto `private`. O padrão já existe no projeto para `record_profile_consent` e `update_my_visibility`.
2. Para `account_can_write` e `can_view_profile_photo`, preservar as assinaturas e nomes públicos usados pelas policies, mas fazer os wrappers invoker delegarem às implementações privadas. Confirmar permissões e comportamento de RLS/Storage antes de considerar a migração completa.
3. Para `discover_profiles`, `discover_profile_photos` e `hidden_ids`, preservar a interface RPC e os tipos de retorno. A implementação privada fará o trabalho privilegiado; os wrappers públicos serão invoker. Adicionar ao `hidden_ids` a condição de sessão autenticada e conta ativa.
4. Fixar `search_path` dos helpers privados em `pg_catalog` e qualificar explicitamente referências a objetos de outros schemas.
5. Testar antes de produção: permissões anon/authenticated; cada RPC com JWT real; bloqueio em ambas as direções; perfil próprio/inativo; projeção pública; caminhos e bloqueios no Storage com upload/leitura HTTP; e operações RLS de escrita em todas as tabelas dependentes de `account_can_write`.

**Risco e aprovação:** ainda não foi executada nenhuma DDL nem alterada qualquer função. A refatoração exige migration coordenada de funções e policies/ACLs, seguida de testes. O SQL final deve ser apresentado e aprovado explicitamente antes da aplicação em produção.

#### 8.13 Refatoração das cinco funções privilegiadas — migration aplicada (30/11/2026)

**Status: DDL aplicada em produção e metadados verificados.** Migration registrada como `refactor_public_security_definer_functions` e versionada em `supabase/manual_sql/20261130_refactor_public_security_definer_functions.sql`.

As cinco implementações privilegiadas foram movidas para o schema não exposto `private`:
- `private.account_can_write_impl()`
- `private.can_view_profile_photo_impl(text)`
- `private.discover_profiles_impl()`
- `private.discover_profile_photos_impl()`
- `private.hidden_ids_impl()`

Os nomes públicos e assinaturas originais foram preservados como wrappers `SECURITY INVOKER`. As implementações privadas são `SECURITY DEFINER`, pertencem a `postgres`, fixam `search_path = pg_catalog, private` e qualificam explicitamente as referências a outros schemas. As funções públicas fixam `search_path = pg_catalog`.

**Permissões consultadas após a migration:**
- wrappers públicos: `SECURITY INVOKER`, EXECUTE concedido somente a `authenticated`; sem EXECUTE para `anon` ou `PUBLIC`;
- implementações privadas: `SECURITY DEFINER`, owner `postgres`, EXECUTE concedido a `authenticated` para permitir a delegação pelos wrappers invoker; sem EXECUTE para `anon` ou `PUBLIC`;
- schema `private`: USAGE concedido a `authenticated`.

**Preservação da lógica:** as definições originais foram obtidas por `pg_get_functiondef` antes da alteração. Foram preservados os 36 campos/labels da projeção pública, os filtros de conta ativa, exclusão do próprio perfil, bloqueios recíprocos, validação de prefixo e visibilidade de fotos. A função `hidden_ids()` agora retorna conjunto vazio quando não há sessão ou quando a conta não está ativa.

**Advisor após a migration:** os cinco avisos `authenticated_security_definer_function_executable` deixaram de aparecer. Permanecem quatro avisos INFO de RLS habilitado sem policies em tabelas privadas/de acesso interno (`private.consent_events`, `private.invite_config`, `public.account_deletion_state`, `public.report_retention_holds`), intencionais no modelo atual, e o aviso WARN de proteção contra senhas vazadas desativada por limitação do plano.

**Teste HTTP real das cinco RPCs — aprovado (30/11/2026):** o usuário executou localmente `scripts/test_security_definer_refactor_http.py` com JWT real da conta existente `teste7@gmail.com` (perfil 89), usando publishable key. O terminal confirmou:
- todas as cinco RPCs públicas rejeitaram chamadas anônimas;
- `account_can_write` autenticada alcançou o helper privado;
- `discover_profiles` retornou projeções públicas válidas e excluiu o próprio perfil;
- `discover_profile_photos` retornou somente caminhos associados a perfis descobertos;
- `hidden_ids` executou com sessão autenticada;
- `can_view_profile_photo` recusou um caminho de foto inexistente.

O script terminou com `ALL HELPER RPC HTTP TESTS PASSED`. O usuário confirmou que nenhum perfil, bloqueio, foto ou dado de conta foi alterado.

**O que foi validado:** as assinaturas públicas continuam acessíveis às sessões autenticadas esperadas, chamadas anônimas são recusadas e os wrappers invoker conseguem delegar às implementações privadas nos cenários exercitados. `hidden_ids` foi exercitada via HTTP autenticado, mas a conta de teste não tinha bloqueios; portanto, o retorno positivo com bloqueios enviados/recebidos ainda não foi testado por este script.

**Limitações restantes — não considerar a compatibilidade integral de RLS/Storage concluída:**
1. O teste de `can_view_profile_photo` consultou um caminho inexistente pela RPC; não testou download HTTP de um objeto real no Supabase Storage.
2. Ainda faltam testes HTTP reais de leitura de fotos públicas e privadas, incluindo negação para usuário bloqueado e conta inativa, sem expor ou alterar fotos pessoais.
3. Ainda faltam testes de escrita RLS com JWT real nas tabelas que dependem de `account_can_write` (`people`, `likes`, `blocks`, `profile_photos` e `storage.objects`). Devem usar fixtures descartáveis controladas, operações reversíveis e validação de limpeza; não executar UPDATE/DELETE em perfis preservados.
4. O teste atual não criou bloqueios nem validou o resultado positivo de `hidden_ids`; essa matriz deve ser coberta em teste separado, com fixture isolada e restauração garantida.

**Integridade:** o teste HTTP reportado foi somente de leitura e não alterou perfil, bloqueios, fotos ou contas. A refatoração passou pelos testes RPC anônimos/autenticados descritos acima; os testes adicionais de compatibilidade Storage/RLS permanecem pendentes.


#### 8.14 Testes HTTP de compatibilidade RLS com contas de teste existentes (30/11/2026)

**Status: aprovado.** O usuário executou localmente `scripts/test_account_can_write_rls_http.py` com JWTs reais das duas contas de teste existentes:
- proprietário: `capislocooficial@gmail.com`, perfil 90;
- segundo usuário: `teste7@gmail.com`, perfil 89.

Resultados observados no terminal:
- UPDATE do próprio perfil, com os mesmos valores, autorizado pela policy `people` e pelo helper `account_can_write()`;
- SELECT e UPDATE cross-account negados;
- INSERT de like usando a identidade de outro usuário negado;
- INSERT de like pelo proprietário autorizado;
- INSERT de block pelo proprietário autorizado;
- `hidden_ids()` retornou corretamente tanto a relação de bloqueio enviada quanto a recebida;
- todas as linhas temporárias de like e block foram removidas e a limpeza foi verificada.

O terminal terminou com `ALL EXISTING-ACCOUNT RLS TESTS PASSED` e confirmou: **nenhum valor de perfil, foto, objeto Storage ou estado de conta foi alterado**.

**O que este teste comprova:** com sessões HTTP autenticadas reais, as policies RLS de `people`, `likes` e `blocks` e a delegação pelo helper `account_can_write()` funcionaram nos cenários exercitados. Também foi validado o retorno positivo de `hidden_ids()` para bloqueios nas duas direções. As operações temporárias foram limpas.

**Limitações restantes:** este teste não cobre UPDATE/DELETE de `profile_photos` nem upload/download/delete em `storage.objects`. O perfil 89 já atingiu o limite de seis fotos e tem fotos existentes; o perfil 90 não tem fotos, mas seu consentimento de fotos está recusado. Por respeito ao consentimento e para não tocar em fotos existentes, esses perfis não serão usados para criar ou publicar novas fotos. Um teste completo de upload/Storage precisará de uma fixture descartável com consentimento explícito para fotos; não criar contas novas nem reutilizar fotos pessoais sem autorização específica.


#### 8.15 Preparação de fixture descartável para testes Storage (30/11/2026)

**Autorização recebida; criação local pendente.** O usuário autorizou explicitamente criar uma conta descartável, conceder consentimento de fotos durante o onboarding e excluí-la ao concluir os testes. Foi criado `scripts/create_storage_test_account.py`, que usa somente o endpoint público de signup e publishable key, solicita email sob controle do usuário, senha temporária e invite code localmente, e registra as declarações obrigatórias na versão `2026-11-draft-6`.

O script cria somente o usuário Auth. Não cria perfil, não concede consentimento de fotos, não faz upload e não usa service_role. O consentimento deve ser concedido explicitamente pelo usuário no onboarding da aplicação; os testes posteriores devem usar somente imagem sintética/de teste. A conta será excluída ao final pela Edge Function `delete-account`, com verificação do UUID e do email antes da operação.

**Estado:** script commitado na branch `security/profile-photo-integration`; execução local ainda pendente. Não presumir que a conta existe até receber a saída do script e confirmar o estado no banco.


#### 8.16 Testes HTTP de Storage e exclusão da fixture descartável (30/11/2026)

**Status: testes de Storage aprovados; exclusão permanente da fixture confirmada.**

A conta descartável de teste foi:
- Perfil: 97.
- Email: `capes61845@jobkeeping.com`.
- UUID Auth: `c78678bb-e155-49a1-8593-05bd4cfea829`.

O usuário executou localmente `scripts/test_profile_photo_storage_rls_http.py` com sessões JWT reais do proprietário e do visitante. O script terminou com `ALL PROFILE PHOTO AND STORAGE RLS TESTS PASSED`. Foram aprovados upload e download do proprietário, privacidade inicial, negação de acesso do visitante, isolamento de metadados e objetos entre contas, publicação e leitura pública, negação em caminho novo após bloqueio, revogação de publicação, exclusão pelo proprietário e limpeza de objetos/linhas temporárias. Os metadados e objetos originais da fixture (IDs 43, 44 e 45) permaneceram intactos durante o teste.

**Limitação importante de cache:** o teste observou que uma resposta autenticada previamente obtida pode continuar disponível em cache até a expiração do JWT/cache CDN, mesmo após bloqueio ou alteração de visibilidade. O teste de caminho novo confirmou a negação após o bloqueio e a função de autorização retornou falso após revogação. Portanto, não se deve afirmar que a revogação invalida instantaneamente bytes já entregues ou respostas em cache. Esse comportamento deve ser considerado no desenho futuro de entrega de fotos.

**Exclusão da fixture:** após a conclusão dos testes e a verificação da limpeza dos dados temporários, o usuário executou localmente `scripts/cleanup_storage_test_account.py`. A Edge Function de produção `delete-account` respondeu sucesso para a identidade descartável verificada.

Uma consulta SQL somente de leitura posterior confirmou zero registros residuais em todos os locais verificados:

| Recurso consultado | Registros restantes |
|---|---:|
| `auth.users` para o UUID da fixture | 0 |
| `public.people` (perfil 97 ou UUID) | 0 |
| `public.profile_photos` (profile_id 97) | 0 |
| `storage.objects` (bucket `photos`, pasta do UUID) | 0 |
| `private.consent_events` (UUID) | 0 |
| `public.blocks` (perfil 97 em qualquer direção) | 0 |
| `public.account_deletion_state` (UUID) | 0 |

**Conclusão:** a conta descartável, o perfil, os três objetos de foto, os metadados, os eventos de consentimento, os bloqueios relacionados e o estado de exclusão foram removidos pelo fluxo existente. A verificação foi somente de leitura; nenhuma DDL, policy, função ou configuração foi alterada nesta etapa.

**Pendência de produto:** o consentimento específico para fotos ainda não está integrado ao ledger geral de consentimentos. O consentimento concedido nesta fixture serviu apenas para autorizar o teste; não deve ser interpretado como implementação persistente e completa do consentimento de fotos. Qualquer alteração de schema para resolver isso deverá ser proposta e aprovada antes de executar DDL.


#### 8.17 Consentimento específico para fotos (30/11/2026)

**Status: migração de produção aplicada e verificação estrutural concluída; testes HTTP reais ainda pendentes.**

O consentimento para armazenar/processar fotos agora é uma categoria independente no ledger `private.consent_events`, com versão própria (`2026-11-photo-1`) e origem `onboarding` ou `profile_management`. O consentimento pode ser registrado antes da criação do perfil, permitindo que o cadastro registre a autorização antes do primeiro upload. A autorização de armazenamento/processamento é separada da publicação individual de cada foto.

Migrações aplicadas ao projeto `jgxkfuwucshbvfbexrtl`:
- `photo_consent_ledger_and_enforcement` (versão `20261130174832`);
- `fix_interested_in_consent_visibility_id` (versão `20261130174848`).

A implementação:
- adiciona `photos` ao conjunto de categorias e `onboarding` às origens do ledger;
- registra a concessão/revogação de fotos por `record_profile_consent`;
- torna todas as fotos privadas na mesma transação em que a revogação é registrada;
- exige consentimento vigente para novos uploads no Storage e para inserir metadados;
- impede publicar fotos enquanto o consentimento estiver revogado;
- verifica o consentimento vigente tanto na autorização de leitura quanto na RPC de descoberta;
- mantém fotos privadas por padrão mesmo após nova concessão;
- separa no onboarding a declaração de titularidade das fotos da autorização de armazenamento/processamento;
- adiciona controle de concessão/revogação nas configurações do perfil.

**Migração de privacidade aprovada pelo usuário:** todos os registros antigos com `is_public=true` foram alterados para `false`; os arquivos não foram apagados. Verificação SQL posterior encontrou 6 registros de metadados de fotos e 0 fotos públicas. Não foram removidos bytes do Storage.

**Verificação transacional:** foram executados testes SQL com a conta descartável visitante (perfil 89), sempre sob o papel PostgreSQL `authenticated` e dentro de transações explicitamente revertidas. Os testes confirmaram: consentimento inicialmente ausente; tentativa de publicação sem consentimento rejeitada por RLS; concessão reconhecida; publicação permitida com consentimento; função de autorização retornando verdadeiro; revogação reconhecida; foto tornada privada na mesma transação; função de autorização retornando falso após revogação. Uma consulta posterior confirmou 0 eventos de consentimento de fotos persistidos para essa conta, 0 fotos públicas e 6 registros de metadados. Portanto, nenhum evento ou alteração adicional dessa conta foi mantido. O teste reproduzível está em `tests/sql/test_photo_consent_transaction.sql`; ele não faz upload nem altera objetos do Storage.

**Verificação de estrutura:** funções públicas são `SECURITY INVOKER`; implementações privilegiadas permanecem no schema privado. As policies de Storage e `profile_photos` incluem a checagem de consentimento. A função de autorização e a descoberta de fotos também verificam o evento mais recente do ledger.

**Security Advisor:** a única advertência de segurança com severidade warning retornada foi `auth_leaked_password_protection`, já conhecida e indisponível no plano atual. Nenhuma advertência nova foi retornada pela alteração de consentimento.

**Pendências de validação:** os testes unitários novos foram adicionados, mas ainda não foram executados nesta sessão. Também falta um teste HTTP autenticado com JWT real para confirmar o fluxo completo de onboarding, upload negado sem consentimento, upload autorizado, revogação e tentativa de republicação. Não foram criadas novas contas nem reutilizadas fotos pessoais para esse teste.

**Limitação de cache:** URLs assinadas ou respostas já entregues podem continuar acessíveis até expirarem, mesmo após revogação. A revogação impede novas autorizações e torna os metadados privados, mas não invalida instantaneamente bytes já baixados ou URLs assinadas existentes.
