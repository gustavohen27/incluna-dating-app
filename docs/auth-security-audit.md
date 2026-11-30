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
