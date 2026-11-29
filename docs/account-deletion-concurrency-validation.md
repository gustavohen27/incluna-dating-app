# Incluna — validação de concorrência entre upload e exclusão de conta

**Data:** 2026-11-29  
**Ambiente:** Supabase produção  
**Edge Function:** `delete-account`  
**Resultado:** aprovado no cenário testado

## Objetivo

Verificar se a exclusão de uma conta aguarda um upload de foto já iniciado, impede que a operação concorrente deixe arquivos órfãos e conclui a limpeza do Storage.

## Procedimento

1. Foi instalado temporariamente um trigger de teste em `storage.objects`, limitado ao diretório de uma conta de teste específica.
2. O trigger permanente `guard_photo_upload_during_account_deletion` permaneceu ativo e executou antes do trigger temporário.
3. O trigger temporário aguardou 20 segundos durante a inserção da metadata do objeto.
4. O upload foi iniciado; cinco segundos depois, a Edge Function `delete-account` foi chamada com a autenticação da própria conta de teste.
5. Após o teste, o estado da conta, os registros de fotos e os objetos do bucket foram verificados no SQL Editor.
6. O trigger e sua função temporários foram removidos.

## Resultado observado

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

## Triggers após a limpeza

A consulta final retornou somente os triggers esperados:

- `guard_photo_upload_during_account_deletion` — proteção permanente de uploads durante exclusão.
- `protect_objects_delete` — trigger interno de proteção de exclusão do Storage.
- `update_objects_updated_at` — trigger interno de atualização de timestamp.

O trigger temporário `zz_test_delay_photo_insert_20261129` e a função `incluna_test_delay_photo_insert_20261129()` foram removidos.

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

O teste real confirma o cenário específico de **um upload em andamento concorrendo com a exclusão**. Não deve ser interpretado como prova de todos os cenários de carga ou de múltiplos uploads simultâneos.

O retry de bloqueio repete somente erros com código `57014`, com até 8 tentativas e intervalo de 500 ms. Como o timeout de uma instrução PostgREST pode consumir vários segundos, o tempo total no pior caso pode ser elevado. O teste real terminou em 18,59 segundos, mas vale monitorar a duração em produção e, se necessário, ajustar o limite de tentativas com base nos limites efetivos da Edge Function.

## Próximas validações recomendadas

1. Confirmar em um teste controlado que um novo upload é rejeitado quando a conta já está em estado `deleting`.
2. Testar dois ou mais uploads concorrentes antes de uma exclusão.
3. Manter cobertos por testes automatizados os cenários de mais de 100 objetos e falha parcial de remoção.
4. Concluir o manual operacional de exclusão de contas, incluindo recuperação, verificações, ordem de operações e rollback.

**Conclusão:** proteção de concorrência aprovada para o cenário real executado em produção; demais cenários listados continuam sendo validações separadas.
