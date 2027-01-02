# Incluna — arquitetura do chat (v1)

## Escopo

- Conversas individuais entre dois perfis autorizados por Match mútuo ou por solicitação de mensagem aceita.
- Somente mensagens de texto, até 4.000 caracteres por mensagem, com payload bruto limitado a 16.000 bytes antes do processamento.
- Histórico persistente, carregado em páginas de até 50 mensagens.
- Atualização em tempo real com Supabase Realtime Broadcast em um canal privado por usuário (inbox), incluindo novas mensagens e eventos de início/fim de conversa.
- Contador de mensagens não lidas por participante.
- Limite de envio: 30 mensagens por conta em uma janela móvel de um minuto, aplicado atomicamente no banco e independente da interface.
- Envio idempotente: cada tentativa lógica usa um UUID de requisição; reenvios com a mesma chave e conteúdo retornam a mensagem original sem duplicá-la nem consumir outra cota. Reutilizar a chave com conversa ou conteúdo diferente é rejeitado.

## Regras de acesso

- Uma conversa ativa só existe enquanto há likes recíprocos ou uma solicitação de mensagem aceita, e não há bloqueio entre os perfis.
- A conversa é criada automaticamente no banco quando o segundo like é registrado ou quando uma solicitação de mensagem é aceita.
- Remover qualquer like encerra a conversa. Bloquear também encerra a conversa.
- Conversas encerradas deixam de aparecer para ambos e não aceitam novas mensagens.
- Mensagens e metadados históricos permanecem armazenados para segurança e moderação.
- A exclusão de uma conta encerra as conversas sem apagar o histórico; os IDs de perfil ficam como referências históricas, sem FK para `people`.
- A leitura e o envio passam por RPCs protegidas. O cliente não recebe permissão direta de SELECT/INSERT/UPDATE/DELETE nas tabelas de chat.
- O canal Realtime de inbox só autoriza a própria conta autenticada e com sessão ativa. Eventos de mensagem carregam somente `conversation_id` e `sender_profile_id` (sem corpo, ID ou timestamp da mensagem); o cliente busca o conteúdo pela RPC `list_conversation_messages`, que revalida sessão e participação. Eventos de início/fim e exclusão atualizam a interface sem transmitir conteúdo de mensagem.
- `private.conversation_reads` não é acessível diretamente pelo cliente. O limite de mensagens é calculado a partir dos registros recentes em `public.messages`, sem contador separado.

## Estruturas

- `public.conversations`: par ordenado de perfis, estado e timestamps.
- `public.messages`: mensagens imutáveis de texto.
- `private.conversation_reads`: último instante lido por participante.
- `public.messages`: índice por remetente e data permite contar mensagens na janela deslizante; um advisory lock por conta serializa envios concorrentes entre conversas.

## RPCs expostas

- `list_my_conversations()`
- `list_conversation_messages(p_conversation_id, p_before, p_limit)`
- `send_message(p_conversation_id, p_body, p_client_request_id)`
- `mark_conversation_read(p_conversation_id)`

As implementações privilegiadas ficam no schema `private`, com `search_path` fixo, permissões restritas e validação de sessão/participação.

## Testes manuais após atualizar o frontend

1. Entre com duas contas de teste que tenham Match mútuo.
2. Abra Mensagens nas duas contas; a conversa deve aparecer em ambas.
3. Envie texto em uma conta e confirme o recebimento sem atualizar a página na outra.
4. Atualize a página e confirme que o histórico continua presente.
5. Abra uma conversa com mais de 50 mensagens e use “Carregar mensagens anteriores”.
6. Confirme que mensagens recebidas aumentam o contador de não lidas na lista e que abrir a conversa zera o contador.
7. Remova o Match ou bloqueie a outra conta: a conversa deve desaparecer e o envio deve ser recusado.
8. Tente abrir o mesmo UUID de conversa com uma terceira conta: a RPC e o canal privado devem negar o acesso.
9. Tente enviar uma mensagem vazia ou maior que 4.000 caracteres: o banco deve rejeitar.
10. Envie mais de 30 mensagens em qualquer janela de 60 segundos na mesma conta: o envio adicional deve ser bloqueado temporariamente, inclusive entre conversas diferentes.
11. Reenvie uma chamada com o mesmo `p_client_request_id` e conteúdo: a RPC deve retornar o mesmo ID de mensagem; a mesma chave com conteúdo diferente deve ser rejeitada.
12. Execute `tests/sql/test_chat_message_abuse_controls.sql` no SQL Editor do Supabase; o teste usa uma transação revertida e não deixa mensagens de teste persistidas.
13. Execute `tests/sql/test_chat_realtime_payload_minimization.sql` para verificar que os eventos Realtime não expõem conteúdo nem dados internos de idempotência.

## Observações

- A UI não oferece ainda anexos, imagens, áudio, chamadas, indicador de digitação, recibos detalhados de leitura ou busca no histórico.
- A política de bloqueio adotada na v1 encerra e oculta a conversa para ambos; o histórico continua preservado no servidor.
- O comportamento de retenção e acesso a mensagens após exclusão de conta deve ser revisado com a política de privacidade antes do lançamento público.
