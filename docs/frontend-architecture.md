# Arquitetura do frontend Incluna

**Status:** Next.js, autenticação SSR, onboarding, edição/autosalvamento de perfil, descoberta filtrada, leitura da galeria privada, upload inicial e exclusão de fotos implementados. A última alteração da galeria aguarda validação local de lint, testes e build. 
**Branch:** `security/profile-photo-integration`  
**Data:** 2026-11-30

## Decisão

O frontend definitivo será desenvolvido separadamente do protótipo Streamlit usando Next.js App Router, React e TypeScript.

O Streamlit permanece temporariamente disponível para validar fluxos existentes, mas não será o destino da interface do produto. Não será feita uma reformulação extensa do Streamlit.

## Limites entre camadas

- **Frontend:** apresentação, navegação, acessibilidade, estado visual e validação de experiência.
- **Supabase/backend:** autenticação, autorização, regras de negócio, consentimentos, privacidade, validação de dados, operações e projeções de descoberta.
- **Contratos compartilhados:** o frontend deve consumir operações explícitas e seguras. Não deve recriar regras críticas em componentes React nem acessar dados privados de terceiros diretamente.

Nenhuma chave privilegiada/service-role pode ser incluída no navegador. A integração deve usar apenas credenciais públicas apropriadas e políticas/RPCs já revisadas.

## Estado implementado

- Clientes Supabase SSR separados para browser e servidor, middleware compatível com Next.js 15 e páginas de login/cadastro/callback.
- A rota `/` exige sessão e perfil; sem sessão redireciona para `/login`, sem perfil para `/onboarding`.
- O onboarding coleta Name, Age, City, Looking for e Relationship status. A Server Action valida os dados e insere somente `data` em `public.people`, deixando o vínculo da conta ao default `auth.uid()` e à RLS existente.
- A rota privada `/perfil` lê somente a linha do próprio usuário e organiza os campos nas categorias Basic, Personality, Appearance e Lifestyle. Personality possui MBTI, Big Five e Outros sistemas.
- A alteração de visibilidade é enviada por Server Action à RPC existente `update_my_visibility`, com um único campo por chamada. A UI não atualiza diretamente a coluna `visibility`.
- Os campos sem configuração explícita são tratados como privados.
- A galeria de seis posições consulta `profile_photos` apenas para o perfil autenticado, ordena por posição e gera URLs assinadas de cinco minutos a partir do bucket privado `photos`. Cada foto tem controle individual para publicar ou tornar privada; a política/RLS e o consentimento ativo continuam sendo a autoridade final. A interface não usa URLs públicas nem armazena URLs assinadas em banco.
- O gerenciamento de fotos permite registrar consentimento explícito (declaração de titularidade + autorização de processamento), enviar imagens e excluir fotos. O upload converte JPEG/PNG/WebP para JPEG no navegador, redimensiona até 1080 px e remove metadados por re-renderização em canvas; arquivos de entrada e saída ficam limitados a 2 MiB. Os metadados são inseridos privados por padrão. O limite de seis, consentimento, titularidade da pasta e permissões de remoção continuam impostos pelo Supabase. Falhas de lote tentam remover metadados e objetos enviados.
- **Limite de segurança conhecido:** a normalização de imagem do novo frontend ocorre no navegador e pode ser contornada por chamadas diretas à API. O bucket ainda aplica tamanho/MIME, RLS, consentimento e limite de quantidade, mas a validação do conteúdo real da imagem no servidor (equivalente ao `normalize_profile_image()` Python) precisa ser portada antes do lançamento público. Esta é uma primeira integração funcional, não uma validação de mídia à prova de cliente malicioso.
- A barra de filtros de descoberta apresenta as categorias principais e subcategorias de personalidade. Os elementos ainda são organizacionais/visuais; filtros efetivos dependem da integração com a projeção pública do backend.
- O botão Messages está presente na barra superior, desabilitado até a futura implementação do chat global.
- A descoberta, recomendações, Matches e Curtiram você continuam vazios intencionalmente. O Incluna ainda não tem usuários e não foi lançado publicamente.

Nenhuma alteração SQL ou de configuração remota foi feita para estas páginas.

## Layout padrão aprovado

O layout escuro é a referência padrão: preferências na barra lateral esquerda; seletor Amizade/Romance, Messages, Perfil e Configurações no topo à direita; visualizador compacto centralizado; informações abaixo; Matches e Curtiram você no final. Mudanças nessa composição exigem decisão explícita.

## Estratégia de migração

1. Validar localmente autenticação, onboarding, categorias, grade de fotos e alterações de visibilidade.
2. Implementar edição de respostas usando as opções de `tipos.py` e os IDs estáveis de `profile_schema.py`.
3. Migrar campos opcionais com consentimentos individuais, preservando `record_profile_consent`.
4. Validar localmente o upload, consentimento, exclusão e recuperação de falhas. Portar a validação real de imagem para o servidor antes do lançamento; executar teste HTTP concorrente do limite de seis e concluir o teste de ciclo de vida de URLs assinadas/cache. A leitura, publicação individual, upload inicial e exclusão já estão integrados.
5. Conectar filtros de descoberta somente às projeções públicas e RPCs autorizadas.
6. Implementar mensagens depois de especificar autenticação, autorização entre participantes, bloqueios, denúncias, limites antiabuso e retenção.

## Restrições

- Não migrar todos os fluxos em uma reescrita única.
- Não alterar políticas SQL ou schema como parte de simples trabalho visual.
- Não adicionar dependências/serviços pagos sem necessidade concreta.
- Não criar perfis fictícios que possam ser confundidos com usuários reais.
- Não remover o protótipo Python/Streamlit durante a fase inicial.
- Não habilitar cadastro público enquanto documentos legais, política server-side de senha e testes de segurança estiverem pendentes.
