# Validação HTTP de concorrência e comportamento histórico de URLs assinadas

> **Nota de arquitetura (01/12/2026):** o script abaixo documenta e testa o comportamento nativo do Supabase Storage para URLs assinadas, incluindo sua limitação como credencial bearer. Ele não representa mais o fluxo de entrega usado pelas interfaces atuais: Next.js usa `GET /api/profile-photos/[photoId]` com verificação por solicitação, e o Streamlit baixa bytes após revalidar sessão e autorização. O script permanece como evidência histórica/diagnóstico do comportamento do Storage; não executar sem confirmar novamente a conta descartável e o estado dos dados.

## Fixture e segurança

Script: `scripts/test_profile_photo_concurrency_and_signed_urls_http.py`

O script usa exclusivamente a conta descartável `capislocooficial@gmail.com`, perfil 90, com chave publishable e autenticação por senha digitada localmente. Não usa `service_role`. Antes de criar qualquer dado, exige que o perfil continue pertencendo ao UUID esperado e que não existam registros de fotos nem objetos no bucket `photos`. Se o estado diferir, aborta sem modificar dados.

Estado consultado em 30/11/2026 às 23:13 (horário de Brasília):
- Perfil 90: conta ativa.
- Registros em `profile_photos`: 0.
- Objetos no bucket na pasta da conta: 0.
- Consentimento de fotos: revogado.
O script concede consentimento apenas durante os testes e tenta restaurar o estado anterior ao terminar. O ledger append-only mantém os eventos de teste.

## Teste de concorrência

O script dispara oito uploads HTTP simultâneos para caminhos únicos da conta. O resultado esperado é exatamente seis uploads aceitos e dois recusados pelo trigger de limite no Storage. Em seguida, tenta registrar os seis metadados em paralelo e tenta inserir um sétimo registro, que deve ser recusado pelo trigger da tabela.

Todos os objetos e metadados sintéticos são removidos em bloco de limpeza. O teste não altera fotos de outras contas.

## Teste de ciclo de vida de URL assinada

O script envia um PNG sintético com `cache-control: 0`, publica o registro temporário e cria uma URL assinada:
1. A URL recém-criada deve entregar os bytes exatos.
2. Depois de tornar a foto privada, a URL assinada anteriormente emitida ainda deve funcionar enquanto seu token estiver válido. Isso é esperado: a URL assinada é uma credencial bearer independente da política de leitura autenticada e da visibilidade atual do registro.
3. Uma URL com validade de cinco segundos, consultada somente após oito segundos, deve ser recusada.
4. Depois da exclusão do objeto, a URL anterior deve deixar de entregar o conteúdo. O script aguarda 70 segundos para cobrir a janela de propagação de invalidação do Smart CDN documentada pela Supabase.

O script imprime os cabeçalhos de cache observados. A execução ainda é necessária; não considerar os resultados aprovados até que o script termine com `ALL PHOTO CONCURRENCY AND SIGNED-URL TESTS PASSED.`

## Limitações que permanecem

- Tornar uma foto privada não revoga URLs assinadas já emitidas.
- Expirar um token não garante, por si só, que uma resposta já armazenada em cache desapareça imediatamente.
- Excluir o objeto invalida o cache do Smart CDN, mas a documentação da Supabase informa que a propagação pode levar até 60 segundos; navegadores também podem conservar bytes já baixados.
- O teste mede o comportamento real do projeto e registra os cabeçalhos, mas não promete recolher cópias que já chegaram ao dispositivo de alguém.
- A entrega por endpoint/proxy com autorização revalidada por solicitação foi implementada para as interfaces atuais. Ela impede o uso de uma URL assinada antiga, mas não recolhe bytes já entregues e ainda precisa de testes HTTP ponta a ponta.

Referências oficiais:
- Supabase Storage Smart CDN: https://supabase.com/docs/guides/storage/cdn/smart-cdn
- Supabase Storage downloads e URLs assinadas: https://supabase.com/docs/guides/storage/serving/downloads
