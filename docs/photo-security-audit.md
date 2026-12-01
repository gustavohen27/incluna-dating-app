# Auditoria de segurança do sistema de fotos — Incluna

Data: 29/11/2026  
Escopo: aplicação Streamlit, módulo `db.py`, políticas RLS, funções SQL de descoberta/visibilidade, bucket Storage `photos` e fluxo de exclusão de contas.  
Ambiente: projeto Supabase de produção ligado ao repositório.  
Estado: auditoria inicial, somente leitura. Nenhum código, política, dado ou configuração foi alterado durante esta auditoria.

## Resumo executivo

A base atual já contém controles importantes: bucket privado, limite de 2 MiB por objeto, MIME types permitidos, fotos privadas por padrão, publicação individual, remoção de EXIF durante a normalização, URLs assinadas curtas, RLS, bloqueio recíproco e proteção de upload concorrente com exclusão.

A auditoria encontrou dois problemas que devem ser corrigidos antes de ampliar o uso do sistema:

1. **P1 — A autorização de leitura não verifica se o próprio usuário autenticado ainda está ativo.** As funções de descoberta e leitura verificam o estado da conta proprietária da foto, mas não verificam o estado da conta que está tentando visualizar. Isso é especialmente relevante porque tokens JWT existentes não são automaticamente invalidados no instante em que uma conta é excluída.
2. **P1 — O processamento de imagens não limita o tamanho/dimensões do arquivo de entrada antes de decodificá-lo.** O limite de 2 MiB do Storage protege o objeto final, mas a imagem original é aberta e decodificada no servidor Streamlit antes do upload. Um arquivo enorme ou uma imagem com dimensões abusivas pode consumir memória e CPU.

Também há controles que existem somente na interface e, portanto, podem ser contornados por chamadas diretas à API.

## Achados priorizados

### P1 — Falta validar o estado da conta do visualizador

**Evidência**

- `public.can_view_profile_photo(text)` exige `auth.uid() IS NOT NULL`, mas não exige que exista uma linha correspondente a `account_deletion_state` com estado `active` para esse `auth.uid()`.
- `public.discover_profiles()` verifica que os perfis proprietários estão ativos, mas não verifica se a conta do usuário que chama a função está ativa.
- `public.discover_profile_photos()` depende de `discover_profiles()` e também não adiciona uma validação independente do estado do visualizador.
- A exclusão de um usuário não invalida imediatamente todos os JWTs já emitidos. Um token ainda válido pode continuar autenticando requisições até expirar.

**Risco**

Uma conta em processo de exclusão — ou um usuário com token ainda válido após a exclusão — pode continuar consultando perfis e fotos públicas de outras pessoas durante a validade restante do token. O estado `deleting` já bloqueia a descoberta do perfil proprietário, mas atualmente não bloqueia o usuário que está tentando visualizar.

**Correção recomendada**

- Criar uma verificação central e consistente de que `auth.uid()` possui estado `active`.
- Aplicá-la a `can_view_profile_photo` e às RPCs de descoberta.
- Negar acesso quando o visualizador não tiver uma conta ativa, inclusive quando não existir perfil próprio.
- Preservar as regras atuais de bloqueio recíproco e estado ativo do proprietário.

**Testes necessários**

- Usuário ativo consegue ver uma foto pública autorizada.
- Usuário com estado `deleting` não consegue descobrir perfis nem ler fotos de terceiros.
- JWT ainda válido de conta excluída não consegue descobrir perfis nem ler fotos.
- Usuário autenticado sem estado de conta válido não consegue acessar a descoberta.
- Bloqueio recíproco continua negando os dois sentidos.

### P1 — Imagem é decodificada antes de limites de entrada

**Evidência**

Em `db.py`, `upload_photo()` executa `Image.open(uploaded_file)`, aplica `ImageOps.exif_transpose` e converte a imagem para RGB antes de validar tamanho em bytes ou dimensões máximas. O limite de 2 MiB configurado no bucket vale para o arquivo final enviado ao Storage, não para o arquivo original recebido pelo Streamlit.

**Risco**

Um arquivo de entrada muito grande ou com dimensões extremamente altas pode consumir memória e CPU durante a decodificação, mesmo que a imagem resultante seja reduzida para 1080 × 1080 e enviada com menos de 2 MiB.

**Correção recomendada**

- Rejeitar arquivos de entrada acima de um limite de bytes antes de abrir a imagem.
- Verificar dimensões e quantidade total de pixels antes da conversão.
- Tratar explicitamente imagens inválidas e avisos/erros de decompression bomb do Pillow.
- Considerar validar o arquivo e depois reabri-lo para processamento, sem confiar na extensão enviada pelo navegador.
- Manter a normalização atual, a remoção de EXIF e a conversão para JPEG.

**Testes necessários**

- Arquivo acima do limite de bytes é rejeitado antes da decodificação.
- Imagem com dimensões/pixels acima do limite é rejeitada.
- Arquivo corrompido ou com conteúdo que não é imagem é rejeitado.
- JPEG, PNG e WebP válidos continuam funcionando.
- EXIF/GPS continua ausente no arquivo normalizado.

### P2 — Limite de seis fotos existe apenas na interface

**Evidência**

O onboarding verifica `len(files) > 6` no `app.py`. As políticas atuais de Storage permitem que uma conta ativa autenticada envie objetos para sua própria pasta, respeitando o bucket e o estado da conta. A política de INSERT em `profile_photos` verifica propriedade, caminho e estado privado inicial, mas não impõe uma quantidade máxima de fotos por perfil.

**Risco**

Uma pessoa pode contornar o limite da tela e chamar diretamente a API autenticada para enviar mais arquivos e registrar mais fotos. O limite por arquivo de 2 MiB não é um limite de quantidade ou de armazenamento total por conta.

**Correção recomendada**

Definir o limite de fotos e aplicá-lo no backend, não somente no Streamlit. A implementação deve considerar concorrência para impedir que uploads simultâneos ultrapassem o limite. Reutilizar `upload_photo()` e a proteção de concorrência existente; não criar um segundo fluxo de upload.

**Decisão de produto pendente**

Confirmar se seis fotos continuará sendo o limite definitivo ou se o produto terá limites diferentes por plano/conta. Não implementar monetização ou planos agora.

### P2 — URLs assinadas e cache precisam de teste de ciclo de vida

**Evidência**

- `photo_urls()` cria URLs assinadas com validade padrão de 300 segundos.
- O teste real já confirmou bloqueio de novas requisições autenticadas diretas após bloqueio recíproco.
- O teste documentado não valida a revogação de URLs assinadas emitidas antes do bloqueio, nem o comportamento de cache do navegador/CDN.
- Um objeto marcador vazio observado no bucket tinha metadado `cacheControl: max-age=3600`; esse marcador não é uma foto e não comprova sozinho o cache de imagens reais.

**Risco**

Uma URL assinada previamente emitida pode continuar funcionando até expirar. Além disso, bytes já baixados ou armazenados em cache não podem ser recolhidos. O comportamento de cache de imagens reais precisa ser conhecido para definir a expectativa de revogação.

**Correção/revisão recomendada**

- Testar uma foto real com URL assinada antes e depois de bloquear, tornar privada e excluir.
- Inspecionar os cabeçalhos Cache-Control reais.
- Manter URLs curtas, não registrá-las em logs e não persistir URLs assinadas no banco.
- Se o produto exigir revogação praticamente imediata, avaliar um endpoint/proxy de mídia que revalide autorização a cada requisição; isso tem custo e complexidade maiores e não deve ser adotado sem necessidade demonstrada.

### P2 — Moderação e abuso de imagens ainda não fazem parte do fluxo

**Evidência**

A interface mostra um aviso para enviar apenas fotos próprias ou avatares, mas não existe no fluxo atual uma verificação automática ou revisão de conteúdo antes de tornar uma foto pública. Há mecanismos de denúncia e bloqueio, mas isso não substitui prevenção e resposta a abuso de imagens.

**Risco**

Fotos não consensuais, impersonação, conteúdo sexual explícito, imagens de menores ou material ilegal podem ser enviados e publicados por usuários.

**Recomendação**

Antes de abrir o app ao público, definir regras de conteúdo, fluxo de denúncia, remoção rápida, revisão administrativa e tratamento de reincidência. Avaliar moderação proporcional ao orçamento. Não contratar serviços pagos nesta etapa sem comparar alternativas.

### P3 — Marcador de pasta vazia órfão no Storage

**Evidência**

A consulta de somente leitura encontrou um único objeto `.emptyFolderPlaceholder` de tamanho zero no bucket `photos`, sem registro de foto correspondente. É um marcador de pasta vazia associado a uma pasta de conta de teste já removida.

**Impacto**

Não contém bytes de uma foto e não representa exposição de imagem. É resíduo de organização do Storage, não uma vulnerabilidade crítica.

**Recomendação**

Incluir marcadores vazios órfãos no procedimento de limpeza de Storage, se isso puder ser feito sem prejudicar o inventário e a idempotência já testados. Não alterar agora a função de inventário: ela ignora esses marcadores intencionalmente para não tratá-los como fotos.

## Controles positivos confirmados

- Bucket `photos` está privado.
- Limite do bucket: 2 MiB por objeto.
- MIME types permitidos no bucket: JPEG, PNG e WebP.
- Fotos são registradas como privadas por padrão.
- A publicação de cada foto é uma escolha separada do usuário.
- O processamento atual aplica orientação EXIF, reduz a imagem para no máximo 1080 × 1080, converte para JPEG e remove metadados EXIF do arquivo final.
- Caminhos de upload usam UUID da conta e nome aleatório.
- RLS está habilitada nas tabelas relevantes e em `storage.objects`.
- Políticas de leitura de fotos públicas chamam `can_view_profile_photo`.
- O bloqueio recíproco foi validado por teste real da API autenticada do Storage.
- Upload concorrente com exclusão de conta e bloqueio de upload após estado `deleting` foram testados anteriormente.
- URLs assinadas têm validade padrão de cinco minutos no helper atual.

## Estado observado durante esta auditoria

- Perfis: 0.
- Registros em `profile_photos`: 0.
- Objetos no bucket: 1 marcador de pasta vazia com zero bytes; nenhum objeto de imagem foi identificado.
- O bucket continua privado.

Esses números descrevem o instante da consulta e podem mudar.

## Plano de correção sugerido

1. Corrigir a autorização do visualizador ativo nas funções de descoberta e leitura.
2. Adicionar limites de bytes e pixels antes da decodificação de imagens.
3. Definir e impor no backend o limite de fotos por perfil, com proteção contra concorrência.
4. Testar URLs assinadas, bloqueio, privacidade, exclusão e cache usando imagens reais temporárias.
5. Planejar moderação e resposta a abuso antes da abertura pública.
6. Avaliar limpeza de marcadores vazios órfãos sem alterar o comportamento de inventário validado.

## Limites desta auditoria

- Esta é uma revisão inicial de código e configuração, não um pentest externo.
- Não foram executadas requisições maliciosas nem testes de carga.
- Não foram alterados código, banco, Storage, políticas ou contas.
- A auditoria não certifica a segurança integral do projeto; os achados devem ser corrigidos e testados individualmente.


## Correção do achado P1 — concluída em 29/11/2026

**Status: aplicada em produção e verificada transacionalmente.**

As funções `public.can_view_profile_photo(text)` e `public.discover_profiles()` agora exigem que o usuário autenticado tenha uma linha em `public.account_deletion_state` com `status = 'active'`.

Consequências:
- Contas em estado `deleting` não podem descobrir perfis.
- Contas em estado `deleting` não podem autorizar a leitura de fotos públicas pelo Storage.
- Tokens JWT ainda válidos de contas cujo estado permaneça `deleting` não recuperam esse acesso.
- Contas sem uma linha de estado ativa também recebem negação.
- `discover_profile_photos()` herda a restrição porque depende de `discover_profiles()`.
- As verificações existentes do proprietário ativo, bloqueio recíproco, caminho de Storage e foto pública foram preservadas.

**Verificação realizada:** dentro de uma transação revertida, foi selecionada uma conta de teste existente, o JWT foi simulado no contexto SQL e o estado foi alternado temporariamente para `deleting`. A descoberta retornou zero linhas e `can_view_profile_photo()` retornou `false`. A transação foi revertida, sem alteração persistente da conta.

Também foi confirmado após a aplicação:
- Ambas as funções continuam `SECURITY DEFINER`.
- O `search_path` continua restrito a `pg_catalog, public`.
- O papel `authenticated` mantém permissão de execução.
- Os nomes e tipos de retorno das funções foram preservados.

**Limitação:** a verificação transacional comprova o bloqueio pela camada SQL, mas ainda não substitui um teste HTTP real do Storage com JWT de uma conta de teste em estado `deleting`. Esse teste direto deve ser feito antes de considerar a correção totalmente validada ponta a ponta.

Arquivo SQL aplicado e versionado: `supabase/manual_sql/20261129_active_viewer_photo_access.sql`.


## Correção do processamento de imagens — implementada no código, aguardando execução dos testes

Em 29/11/2026 foi adicionado `image_validation.py` e `db.upload_photo()` passou a usar `normalize_profile_image()` antes do upload.

Controles adicionados:
- Limite de entrada de 2 MB verificado antes de decodificar.
- Formato real identificado pelo Pillow, sem confiar no nome ou MIME type enviado pelo cliente.
- Apenas JPEG, PNG e WebP aceitos.
- Arquivos corrompidos ou não identificáveis são rejeitados.
- Dimensão máxima por lado de 12.000 pixels.
- Limite de 20 milhões de pixels, verificado antes do carregamento completo.
- Avisos/erros de decompression bomb tratados como rejeição.
- Imagens animadas rejeitadas.
- Verificação de integridade antes da decodificação completa.
- Normalização para JPEG RGB, redimensionamento máximo 1080 × 1080 e remoção de metadados ao regravar.
- Limite de 2 MB também aplicado ao resultado processado.

Testes automatizados adicionados em `tests/test_image_validation.py` para imagem válida, redimensionamento, excesso de bytes, arquivo corrompido, formato falso e excesso de pixels.

**Status de validação:** os arquivos e testes foram adicionados ao repositório, mas a suíte ainda não foi executada neste ambiente. Não considerar esta correção validada em runtime até executar `python -m unittest discover -s tests -v` no ambiente do projeto e confirmar o fluxo de upload no Streamlit. Nenhuma alteração no banco ou Storage foi necessária para esta etapa.


## Correção P2 — limite máximo de seis fotos — aplicada e verificada em 29/11/2026

**Status: controles aplicados no banco de produção e no código da aplicação.**

O limite de seis fotos agora é imposto em duas camadas independentes do banco:

- **Storage:** o trigger `guard_photo_storage_insert()` conta os objetos ativos da pasta da conta no bucket `photos` e rejeita a sétima imagem. Marcadores `.emptyFolderPlaceholder`, objetos arquivados e delete markers não consomem vagas.
- **Metadados:** o trigger `guard_profile_photo_limit()` impede que a tabela `profile_photos` registre mais de seis fotos para a conta proprietária, mesmo que alguém tente inserir registros diretamente pela API.

Os dois triggers bloqueiam a linha da conta em `account_deletion_state` com `FOR UPDATE` antes de contar. Isso serializa novas inserções da mesma conta e mantém a sincronização com a trava usada pelo processo de exclusão: se o upload obtiver a trava primeiro, a exclusão aguarda; se a exclusão mudar o estado primeiro, o upload encontra a conta inativa e é recusado.

Na aplicação:
- `MAX_PROFILE_PHOTOS = 6` é a constante compartilhada.
- A interface usa essa constante para exibir e validar o limite.
- `upload_photos()` rejeita lotes acima de seis antes de iniciar uploads.
- `save_person()` também rejeita mais de seis caminhos e tenta remover os objetos enviados como rollback.
- A proteção real continua sendo a do banco; validações Python e Streamlit são apenas defesa adicional e melhor experiência de uso.

**Verificação SQL transacional:** usando a conta de teste `teste7@gmail.com` (UUID `db7d3a1d-2961-4828-a925-846de0936a6a`), com estado previamente confirmado como `active` e sem perfil, fotos ou objetos:
- Seis inserções de objetos no Storage foram aceitas.
- A sétima inserção de objeto foi rejeitada com `check_violation`.
- Seis registros de metadados foram aceitos.
- O sétimo registro de metadados foi rejeitado com `check_violation`.
- A transação foi revertida.
- Pós-verificação: conta continuou `active`, perfis 0, metadados de fotos 0 e objetos de foto 0.

O Supabase Security Advisor não apontou os novos triggers como funções executáveis por usuários autenticados; os avisos retornados dizem respeito a funções SECURITY DEFINER anteriores e outros itens preexistentes.

**Limitações restantes:** o teste acima executou os triggers dentro de uma transação SQL, não por requisições HTTP reais do Storage; também não foi executado um teste de carga com duas requisições concorrentes. A serialização foi implementada pelo bloqueio exclusivo da linha de estado da conta, mas o comportamento ponta a ponta deve ser validado novamente em testes de integração antes da abertura pública.

Arquivo aplicado e versionado: `supabase/manual_sql/20261129_enforce_six_profile_photos.sql`.

## Validação HTTP real do ciclo de consentimento de fotos — aprovada em 30/11/2026

**Status: aprovada por teste de integração HTTP autenticado no Supabase de produção.**

Script: `scripts/test_photo_consent_lifecycle_http.py`.

Contas descartáveis utilizadas:
- Proprietário: perfil 90.
- Visitante: perfil 89.

O teste utilizou sessões autenticadas reais, chave publishable e senhas fornecidas localmente no terminal. Não utilizou `service_role` nem alterou as fotos preexistentes do perfil 89.

**Verificações aprovadas:**
1. Upload sem consentimento é negado.
2. O proprietário autenticado concede consentimento pela RPC.
3. Uploads sintéticos são aceitos após o consentimento.
4. Metadados são registrados privados por padrão.
5. Outro usuário não consegue baixar foto privada.
6. O proprietário mantém acesso às próprias fotos privadas.
7. O proprietário consegue publicar fotos com consentimento ativo.
8. Outro usuário ativo consegue baixar foto publicada.
9. A foto pública elegível aparece na descoberta.
10. O proprietário revoga o consentimento pela RPC.
11. A revogação torna privadas todas as fotos existentes.
12. O helper de autorização nega o acesso do visitante após a revogação.
13. Uma requisição nova, em caminho Storage ainda não lido pelo visitante, é negada após a revogação.
14. O proprietário mantém acesso às próprias fotos privadas após a revogação.
15. RLS impede republicação enquanto o consentimento está revogado.
16. A descoberta deixa de expor os caminhos após a revogação.
17. Todos os metadados e objetos sintéticos temporários são removidos.
18. O consentimento termina revogado e as fotos preexistentes do visitante permanecem intactas.

Resultado literal do script: `ALL PHOTO-CONSENT HTTP LIFECYCLE TESTS PASSED.`

O ledger de consentimento é append-only; os eventos sintéticos de concessão e revogação foram mantidos intencionalmente como histórico de auditoria.

**Limite da evidência:** o teste comprova o bloqueio de novas requisições autenticadas e o comportamento do Storage após revogação. Não recolhe bytes já baixados nem invalida retroativamente URLs assinadas previamente emitidas ou caches externos; essa limitação permanece documentada na seção de ciclo de vida de URLs assinadas.


## Atualização — entrega de fotos sem URLs assinadas (01/12/2026)

A auditoria histórica acima registrava URLs assinadas curtas como mecanismo de entrega. Esse fluxo foi substituído nas duas interfaces mantidas no repositório:

- **Next.js:** a página `/perfil` não chama mais `createSignedUrls`. As imagens próprias são solicitadas por `GET /api/profile-photos/[photoId]`. A rota valida o usuário com Auth, consulta `session_is_active()`, confirma a titularidade do perfil e do registro da foto sob RLS e baixa o objeto usando a sessão autenticada. A resposta usa `Cache-Control: private, no-store`, `Cross-Origin-Resource-Policy: same-origin` e `X-Content-Type-Options: nosniff`.
- **Streamlit legado:** `db.photo_urls()` foi removida. Fotos próprias são baixadas em bytes somente depois da verificação de sessão ativa e da confirmação de que o caminho pertence à pasta do usuário. Fotos de descoberta exigem uma chamada atual a `can_view_profile_photo(object_name)` antes do download autenticado pelo Storage. O Streamlit recebe bytes, não uma URL bearer reutilizável.
- **Storage:** o bucket continua privado; a rota Next.js e o cliente Streamlit não usam `service_role` para esses downloads.

A mudança evita que uma URL assinada emitida anteriormente continue sendo uma credencial bearer reutilizável durante seu prazo. Ela não consegue recolher bytes já entregues ao navegador ou a outro dispositivo, nem impedir capturas de tela ou cópias locais.

**Validação pendente:** ainda precisam ser executados testes de integração HTTP no Next.js e no Streamlit cobrindo sessão válida, sessão revogada, foto de outro usuário, foto privada, bloqueio, revogação de consentimento e exclusão do objeto. O código foi atualizado, mas não se declara esses testes como aprovados nesta etapa.
