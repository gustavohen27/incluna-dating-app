# Incluna — validação de concorrência entre upload e exclusão de conta

**Data:** 2026-11-29  
**Ambiente:** Supabase produção  
**Edge Function:** `delete-account`  
**Resultado:** aprovado nos dois cenários reais descritos abaixo

## Objetivo

Verificar os dois lados da proteção de concorrência:

1. A exclusão aguarda/coordena com um upload de foto já iniciado e não deixa arquivos órfãos.
2. Um novo upload é recusado quando a conta já está marcada como `deleting`.

## Cenário A — upload em andamento quando a exclusão começa

### Procedimento

1. Foi instalado temporariamente um trigger de teste em `storage.objects`, limitado ao diretório de uma conta de teste específica.
2. O trigger permanente `guard_photo_upload_during_account_deletion` permaneceu ativo e executou antes do trigger temporário.
3. O trigger temporário aguardou 20 segundos durante a inserção da metadata do objeto.
4. O upload foi iniciado; cinco segundos depois, a Edge Function `delete-account` foi chamada com a autenticação da própria conta de teste.
5. Após o teste, o estado da conta, os registros de fotos e os objetos do bucket foram verificados no SQL Editor.
6. O trigger e sua função temporários foram removidos.

### Resultado observado

| Verificação | Resultado |
|---|---:|
| Resposta da Edge Function | HTTP 200 |
| Corpo | `{"success":true}` |
| Tempo da chamada de exclusão | 18,59 s |
| Resposta do cliente de upload | `The read operation timed out` |
| Conta em `auth.users` após a exclusão | Ausente |
| Perfil em `people` após a exclusão | Ausente |
| Estado em `account_deletion_state` após a exclusão | Ausente |
| Registros em `profile_photos` | 0 |
| Objetos reais no bucket `photos` | 0 |

O timeout recebido pelo cliente de upload **não comprova que o cliente recebeu confirmação de upload**. A evidência relevante é que a exclusão retornou sucesso e, na verificação posterior, não restaram conta, perfil, estado de exclusão, registros de fotos ou objetos reais no diretório da conta.

### Triggers após a limpeza

A consulta final retornou somente os triggers esperados:

- `guard_photo_upload_during_account_deletion` — proteção permanente de uploads durante exclusão.
- `protect_objects_delete` — trigger interno de proteção de exclusão do Storage.
- `update_objects_updated_at` — trigger interno de atualização de timestamp.

O trigger temporário `zz_test_delay_photo_insert_20261129` e a função `incluna_test_delay_photo_insert_20261129()` foram removidos.

## Cenário B — tentativa de novo upload depois que a conta entra em estado deleting

### Procedimento

1. Foi utilizada a conta de teste `teste7`, UUID `db7d3a1d-2961-4828-a925-846de0936a6a`.
2. A conta foi colocada em estado `deleting` diretamente em `public.account_deletion_state`, sem executar a Edge Function de exclusão.
3. Pelo onboarding do aplicativo Streamlit, foi tentado enviar uma imagem JPEG usando a sessão autenticada dessa conta.
4. O erro original foi exibido temporariamente na interface com `st.exception(e)`, sem alterar o código de upload nem fazer deploy.
5. O estado e os dados relacionados foram consultados no banco.
6. A conta foi restaurada para `active`, com `deletion_started_at = NULL`.

### Resultado observado

O Storage recusou a tentativa com:

```text
StorageApiError
statusCode: 403
error: Unauthorized
message: Photo upload is not allowed for this account
```

O traceback identificou a falha na chamada de upload de `db.py`, invocada pelo onboarding em `app.py`. A mensagem específica é compatível com a rejeição intencional do trigger permanente `guard_photo_upload_during_account_deletion`.

Consulta posterior ao teste:

| Verificação | Resultado |
|---|---:|
| Estado final da conta | `active` |
| Perfil em `people` | Ausente (`NULL`) |
| Registros em `profile_photos` | 0 |
| Objetos reais no bucket `photos` | 0 |

A conta foi restaurada e a consulta confirmou `active`, `profile_id = NULL`, `registered_photos = 0` e `storage_objects = 0`. Portanto, a tentativa bloqueada não criou perfil, registro de foto ou objeto no Storage.

## Cobertura automatizada existente

Na execução local reportada em 2026-11-29:

```text
deno test supabase/functions/delete-account/
ok | 24 passed | 0 failed
```

Os testes cobrem, entre outros cenários:

- aquisição do bloqueio antes da leitura e limpeza;
- interrupção segura quando o bloqueio falha;
- falhas de consulta do perfil, dos registros de fotos e do inventário;
- rejeição de caminhos de Storage inseguros;
- falha de remoção de objetos sem apagar perfil/Auth;
- recuperação após limpeza parcial do Storage;
- recuperação após falha na exclusão do perfil ou do Auth;
- retry limitado para erro PostgreSQL `57014`;
- inventário recursivo/paginado e ignorar `.emptyFolderPlaceholder`.

## Revisão e limites do resultado

Os dois testes reais confirmam cenários distintos e complementares: **um upload já em andamento quando a exclusão começa** e **uma tentativa de novo upload depois que a conta já está em estado deleting**.

Isso não deve ser interpretado como prova de todos os cenários de carga, especialmente vários uploads simultâneos ou limites extremos de duração.

O retry de bloqueio repete somente erros com código `57014`, com até 8 tentativas e intervalo de 500 ms. Como o timeout de uma instrução PostgREST pode consumir vários segundos, o tempo total no pior caso pode ser elevado. O teste real terminou em 18,59 segundos, mas vale monitorar a duração em produção e, se necessário, ajustar o limite de tentativas com base nos limites efetivos da Edge Function.

## Próximos passos operacionais

1. Testar dois ou mais uploads concorrentes antes de uma exclusão, como validação adicional de robustez, não como condição para considerar aprovados os dois cenários já testados.
2. Manter cobertos por testes automatizados os cenários de mais de 100 objetos e falha parcial de remoção.
3. Concluir o manual operacional de exclusão de contas, incluindo recuperação, verificações, ordem de operações e rollback.

**Conclusão:** os dois cenários reais de proteção upload/exclusão foram aprovados em produção. A proteção bloqueia novos uploads após o início da exclusão e a rotina de exclusão concluiu a limpeza no cenário de upload concorrente executado. Os limites e validações adicionais permanecem explicitados acima.
