# Incluna — manual operacional de exclusão de contas

**Projeto Supabase:** `jgxkfuwucshbvfbexrtl`  
**Branch de referência:** `security/profile-photo-integration`  
**Edge Function:** `delete-account`  
**Bucket de fotos:** `photos`  
**Última revisão:** 2026-11-29

Este documento orienta a operação e a recuperação da exclusão de contas. Ele não substitui revisão de código, política de backup ou os controles de acesso do Supabase.

## 1. O que a exclusão faz

A Edge Function `delete-account` executa as etapas nesta ordem:

1. Valida método HTTP, token Bearer, JSON e confirmação (`delete` ou `excluir`).
2. Valida a sessão com Auth usando o token do próprio usuário.
3. Marca a conta como `deleting` em `public.account_deletion_state`. A atualização espera uploads em andamento que mantenham o bloqueio de linha do estado da conta.
4. Busca o perfil em `public.people`.
5. Reúne caminhos de fotos de `public.profile_photos`, do campo legado `people.data.Photos` e do inventário recursivo do diretório do usuário no bucket `photos`.
6. Valida que todos os caminhos pertencem ao UUID da conta e remove os objetos em lotes de até 100.
7. Remove o perfil em `public.people`, se existir.
8. Remove o usuário de `auth.users` por último. A FK de `account_deletion_state.user_id` remove o estado associado.

A função é projetada para permitir nova tentativa após falhas parciais. Um perfil ausente é permitido; a limpeza do Storage e a remoção Auth podem ser repetidas.

## 2. Efeitos nos dados relacionados

| Dado | Efeito esperado |
|---|---|
| `auth.users` | Usuário removido no final |
| `people` | Perfil removido explicitamente |
| `account_deletion_state` | Removido pela FK quando o Auth é removido |
| `profile_photos` | Removido por FK `ON DELETE CASCADE` do perfil |
| `likes` | Registros relacionados removidos por FK `ON DELETE CASCADE` |
| `blocks` | Registros relacionados removidos por FK `ON DELETE CASCADE` |
| `reports` | Mantidos; referências ao perfil são definidas como NULL por FK `ON DELETE SET NULL` |

**Retenção de reports:** os reports são mantidos por 180 dias, salvo security hold, conforme a política atual do projeto. Não apague reports manualmente como parte da exclusão de uma conta.

A exclusão é destrutiva. Antes de qualquer operação manual, confirme o UUID da conta e o ambiente Supabase.

## 3. Estados da conta

`public.account_deletion_state` é a fonte de controle usada pela proteção de escrita:

- `active`: a conta pode realizar as operações de escrita protegidas.
- `deleting`: novas gravações de perfil e uploads de fotos são bloqueados.

A tabela tem RLS habilitada e acesso direto revogado para `PUBLIC`, `anon` e `authenticated`. A Edge Function usa `service_role`. Não conceda acesso direto ao cliente para contornar essa proteção.

O estado `deleting` é uma trava de segurança, não um indicador de que todos os dados já foram apagados. Uma conta pode permanecer nesse estado após falha intermediária; consulte o estágio da falha e os dados antes de decidir a recuperação.

## 4. Procedimento normal

1. Confirme que está no projeto Supabase correto: `jgxkfuwucshbvfbexrtl`.
2. Confirme a identidade da conta pelo UUID Auth obtido de uma fonte administrativa confiável. Não escolha a conta apenas por semelhança de e-mail ou posição em uma lista.
3. Se necessário, registre o estado inicial e a quantidade de dados para auditoria.
4. Solicite a exclusão pelo fluxo normal do aplicativo, autenticado como a própria conta, com a confirmação exigida pela interface.
5. Aguarde a resposta da Edge Function.
6. Se a função retornar sucesso, execute as verificações da seção 5.
7. Se a função falhar, **não altere imediatamente o estado para `active`**. Siga a seção 6.

Não chame a Edge Function com token de outra conta. Não cole tokens, senhas ou a service role key em logs, tickets ou conversas.

## 5. Verificações após uma exclusão bem-sucedida

Substitua o UUID de exemplo pelo UUID confirmado da conta. Execute no SQL Editor do projeto correto:

```sql
SELECT
    u.id AS auth_user_id,
    p.id AS profile_id,
    s.status AS deletion_status,
    (
        SELECT count(*)
        FROM public.profile_photos pf
        WHERE pf.profile_id = p.id
    ) AS registered_photos,
    (
        SELECT count(*)
        FROM storage.objects o
        WHERE o.bucket_id = 'photos'
          AND split_part(o.name, '/', 1) = 'UUID_DA_CONTA'
          AND o.name <> 'UUID_DA_CONTA'
    ) AS storage_objects
FROM (SELECT 'UUID_DA_CONTA'::uuid AS user_id) target
LEFT JOIN auth.users u ON u.id = target.user_id
LEFT JOIN public.people p ON p.user_id = target.user_id
LEFT JOIN public.account_deletion_state s ON s.user_id = target.user_id;
```

Resultado esperado após sucesso:

- `auth_user_id`: NULL
- `profile_id`: NULL
- `deletion_status`: NULL
- `registered_photos`: 0
- `storage_objects`: 0

A consulta de objetos conta arquivos diretamente sob o prefixo da conta e em subpastas, excluindo a entrada que representa o próprio diretório. Se o resultado não corresponder ao esperado, não declare a exclusão concluída; investigue o diretório e os logs.

Para conferir também os registros relacionados, use:

```sql
SELECT 'likes_from' AS relation, count(*) AS rows
FROM public.likes l
JOIN public.people p ON p.id = l.from_id
WHERE p.user_id = 'UUID_DA_CONTA'::uuid
UNION ALL
SELECT 'likes_to', count(*)
FROM public.likes l
JOIN public.people p ON p.id = l.to_id
WHERE p.user_id = 'UUID_DA_CONTA'::uuid
UNION ALL
SELECT 'blocks_blocker', count(*)
FROM public.blocks b
JOIN public.people p ON p.id = b.blocker_id
WHERE p.user_id = 'UUID_DA_CONTA'::uuid
UNION ALL
SELECT 'blocks_blocked', count(*)
FROM public.blocks b
JOIN public.people p ON p.id = b.blocked_id
WHERE p.user_id = 'UUID_DA_CONTA'::uuid;
```

Após a remoção do perfil, essas relações deixam de ser encontradas por meio de `people`; a limpeza por cascade é garantida pelas FKs descritas na seção 2. Para auditoria de reports, consulte-os separadamente e respeite a retenção de 180 dias/security hold.

## 6. Falhas e recuperação

A Edge Function responde com um campo `stage` em erros internos. Use o estágio e os logs da função para orientar a ação. Não publique dados pessoais nem segredos ao compartilhar logs.

| Estágio | Interpretação | Ação recomendada |
|---|---|---|
| `deletion_lock` | Não foi possível confirmar a trava `deleting` | Verifique estado, conectividade e logs. Não inicie limpeza manual enquanto não souber se a trava foi aplicada. |
| `profile_lookup` | Falha ao consultar o perfil | Mantenha a conta bloqueada se estiver `deleting`; corrija a causa e repita a exclusão pelo fluxo autenticado. |
| `photo_records_lookup` | Falha ao consultar caminhos registrados | Não apague o perfil/Auth. Corrija a consulta e repita. |
| `storage_inventory` | Falha ao listar todo o diretório Storage | Não apague o perfil/Auth. Corrija o inventário/permissão e repita. |
| `storage_path_validation` | Um caminho não passou na validação de propriedade | Interrompa. Investigue o caminho e sua origem. Não remova manualmente até comprovar a propriedade. |
| `storage_cleanup` | Falha ao remover um ou mais lotes | Mantenha `deleting`. Verifique os objetos restantes e repita a Edge Function; ela reinventa o diretório e tenta limpar novamente. |
| `profile_delete` | Falha ao remover o perfil após a limpeza do Storage | Mantenha `deleting`; corrija a causa e repita. O inventário pode estar vazio e a remoção do perfil pode ser repetida. |
| `auth_delete` | Perfil/relacionamentos já podem ter sido removidos, mas Auth ainda existe | Mantenha `deleting` e repita a Edge Function autenticada. O fluxo aceita perfil ausente e tenta remover Auth novamente. |
| `unknown` | Falha não classificada | Consulte logs da Edge Function e estado/dados; não altere estado nem apague registros manualmente sem diagnóstico. |

### Regra principal de recuperação

Se uma exclusão foi solicitada e a função falhou depois de marcar `deleting`, a recuperação padrão é **manter a conta em `deleting`, corrigir a causa e repetir a mesma operação de exclusão**. Não restaure `active` apenas para fazer o login funcionar: isso pode reabrir gravações em uma conta parcialmente apagada.

A função permite retry com perfil ausente, o que é necessário para recuperar falhas na etapa final de Auth. O usuário pode precisar de uma nova sessão válida para chamar novamente a função; se a sessão expirou, não crie uma sessão artificial nem use service role no cliente. Um operador autorizado deve seguir um procedimento administrativo revisado, mantendo a conta bloqueada, ou escalar para recuperação controlada.

### Quando é aceitável restaurar active manualmente

Somente quando **não se pretende mais concluir a exclusão** e uma verificação cuidadosa confirmar que a conta Auth e o perfil continuam presentes e íntegros, que os objetos e registros de fotos esperados continuam coerentes e que nenhuma etapa destrutiva parcial foi concluída. A restauração é uma intervenção administrativa excepcional, não um retry normal.

Depois de confirmar todas essas condições, o operador pode restaurar o estado:

```sql
UPDATE public.account_deletion_state
SET status = 'active',
    deletion_started_at = NULL
WHERE user_id = 'UUID_DA_CONTA'::uuid
  AND status = 'deleting'
RETURNING user_id, status, deletion_started_at;
```

Se o resultado não retornar exatamente a conta esperada em `active`, pare e investigue. Registre motivo, operador, horário e verificações feitas. Nunca execute esse UPDATE em lote.

## 7. Uploads e concorrência

A proteção é composta por camadas:

- `account_can_write()` bloqueia cedo operações RLS de criação de perfil, metadados de fotos e upload.
- `guard_photo_upload_during_account_deletion` consulta o estado e adquire `FOR SHARE` na inserção real de metadata em `storage.objects`.
- A Edge Function altera o estado para `deleting`; essa atualização aguarda uploads que já mantêm o bloqueio e, após o commit, novos uploads são recusados.
- O inventário Storage é recursivo, paginado e limitado em profundidade; ignora `.emptyFolderPlaceholder`.

Validações reais documentadas em `docs/account-deletion-concurrency-validation.md`:

1. Upload já em andamento quando a exclusão começa: a Edge Function retornou HTTP 200 e a verificação posterior encontrou Auth, perfil, estado, registros de fotos e objetos ausentes. O cliente de upload recebeu timeout, portanto esse teste não prova que o cliente recebeu confirmação de upload.
2. Novo upload após a conta entrar em `deleting`: o Storage recusou com HTTP 403 e a mensagem `Photo upload is not allowed for this account`; nenhuma linha de perfil/foto ou objeto foi criado. A conta de teste foi restaurada para `active`.

Os testes não provam todos os cenários de carga. Uploads múltiplos simultâneos e limites extremos devem ser tratados como validações adicionais.

## 8. Logs, monitoramento e escalonamento

1. No Supabase Dashboard, selecione o projeto correto e consulte os logs da Edge Function `delete-account` no horário da tentativa.
2. Procure o evento `delete-account failed` e o campo `stage`.
3. Registre o código/status do erro e o horário, sem copiar Authorization headers, JWT, service role key, senha ou conteúdo privado do perfil.
4. Consulte o estado `account_deletion_state` e os dados relacionados antes de repetir ou intervir.
5. Se o erro for timeout/cancelamento `57014` durante `deletion_lock`, o código atual faz até 8 tentativas com intervalo de 500 ms. O tempo total depende do tempo de cada chamada PostgREST; não assuma que o retry é instantâneo.
6. Se o problema persistir, pare operações manuais e revise logs, limites da Edge Function e estado do banco antes de qualquer alteração.

## 9. Backups e rollback

- Este procedimento não cria backup automaticamente.
- Antes de operações administrativas em massa ou alterações de schema/policies/triggers, confirme que a estratégia de backup do projeto está ativa e que o método de restauração foi compreendido e testado.
- Não prometa recuperação de fotos ou dados sem confirmar a existência, retenção e cobertura de um backup/PITR aplicável.
- Uma exclusão de Auth/perfil já concluída não é revertida restaurando apenas `account_deletion_state`. O registro de estado é removido pela FK; recriar manualmente uma linha `active` não restaura usuário Auth, perfil, relacionamentos ou fotos.
- Não use `supabase db push`, migrations ou scripts SQL de instalação para tentar reverter uma exclusão de conta.
- Para rollback de mudanças de schema/policies/triggers, use um plano separado, revisado e específico para a alteração. Não remova o trigger de proteção como solução improvisada para upload bloqueado.

## 10. Componentes que devem permanecer protegidos

Não remova nem enfraqueça sem revisão e novos testes:

- RLS da tabela `public.account_deletion_state` e seus grants;
- função `public.account_can_write()`;
- trigger `guard_photo_upload_during_account_deletion` e função `public.guard_photo_storage_insert()`;
- trigger `initialize_account_deletion_state_after_insert` e função `public.initialize_account_deletion_state()`;
- policies de INSERT de `public.people`, `public.profile_photos` e `storage.objects` que chamam `account_can_write()`;
- validação JWT da Edge Function `delete-account`.

**Nunca desabilite a verificação JWT no deploy** e nunca exponha a chave `service_role` no aplicativo Streamlit ou no navegador.

## 11. Checklist operacional

- [ ] Projeto Supabase e ambiente confirmados.
- [ ] UUID da conta confirmado por fonte administrativa confiável.
- [ ] Operação e autorização de exclusão confirmadas.
- [ ] Edge Function chamada pelo fluxo autenticado normal.
- [ ] Em caso de falha, estágio e logs revisados antes de qualquer intervenção.
- [ ] Após sucesso, Auth, perfil, estado, registros e Storage verificados.
- [ ] Reports preservados conforme retenção/security hold.
- [ ] Nenhum segredo ou token incluído em logs compartilhados.
- [ ] Resultado e eventuais ações manuais registrados.

**Regra final:** em caso de dúvida, preserve o estado `deleting`, interrompa alterações manuais e investigue. É mais seguro manter a conta bloqueada temporariamente do que reabrir gravações enquanto a exclusão pode estar incompleta.

## 12. Registro de teste integrado autenticado em produção

**Data:** 2026-11-29  
**Ambiente:** Supabase produção  
**Função:** `delete-account` (versão 8, `verify_jwt=true`)  
**Resultado:** aprovado

Foi executado o script local de integração usando a sessão autenticada da própria conta de teste e uma publishable key. A senha e os tokens permaneceram no ambiente local e não foram registrados neste documento.

### Resposta HTTP

```json
{
  "success": true
}
```

**HTTP:** 200

### Verificação posterior no banco

Após a resposta de sucesso, foram feitas consultas independentes em produção para o UUID da conta de teste e seu perfil (ID 88):

| Recurso | Registros restantes |
|---|---:|
| `auth.users` | 0 |
| `public.people` pelo UUID do usuário | 0 |
| `public.people` pelo ID do perfil | 0 |
| `public.profile_photos` | 0 |
| `public.likes` relacionados ao perfil | 0 |
| `public.blocks` relacionados ao perfil | 0 |
| `public.reports` relacionados ao perfil | 0 |
| `public.account_deletion_state` | 0 |
| `storage.objects` pelo proprietário | 0 |
| Objetos Storage com o UUID ou prefixo do perfil | 0 |

A consulta de Storage também foi feita por identificadores do usuário/perfil, sem depender somente do campo de proprietário.

### Conclusão e limites

O teste confirma o caminho completo autenticado: login da conta de teste, validação de identidade pelo script, chamada HTTP autenticada, resposta de sucesso da Edge Function e ausência posterior dos registros e objetos verificados.

A conta usada era descartável e foi excluída permanentemente. Nenhuma outra conta foi alterada. Não houve alteração de código, schema ou deploy durante este teste.

Este registro complementa os testes automatizados e os dois cenários reais de concorrência documentados em `docs/account-deletion-concurrency-validation.md`. Ele não substitui testes de carga com múltiplos uploads simultâneos nem comprova cenários que não foram executados.
