# Arquitetura do frontend Incluna

**Status:** Next.js, autenticação SSR, onboarding básico e página privada de perfil implementados; validação de lint/build e testes funcionais de perfil ainda pendentes.  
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
- A rota privada `/perfil` lê somente a linha do próprio usuário e exibe os cinco campos básicos.
- A alteração de visibilidade é enviada por Server Action à RPC existente `update_my_visibility`, com um único campo por chamada. A UI não atualiza diretamente a coluna `visibility`.
- Os cinco campos básicos são tratados como privados quando não existe uma configuração explícita.
- O botão Messages está presente na barra superior, desabilitado até a futura implementação do chat global.
- A descoberta, recomendações, Matches e Curtiram você continuam vazios intencionalmente. O Incluna ainda não tem usuários e não foi lançado publicamente.

Nenhuma alteração SQL ou de configuração remota foi feita para estas páginas.

## Layout padrão aprovado

O layout escuro é a referência padrão: preferências na barra lateral esquerda; seletor Amizade/Romance, Messages, Perfil e Configurações no topo à direita; visualizador compacto centralizado; informações abaixo; Matches e Curtiram você no final. Mudanças nessa composição exigem decisão explícita.

## Estratégia de migração

1. Validar localmente autenticação, onboarding, leitura do próprio perfil e alterações de visibilidade.
2. Migrar campos opcionais com consentimentos individuais, preservando `record_profile_consent`.
3. Migrar fotos em etapa própria, preservando titularidade, consentimento, limite de seis, bucket privado e publicação individual.
4. Conectar descoberta somente às projeções públicas e RPCs autorizadas.
5. Implementar mensagens depois de especificar autenticação, autorização entre participantes, bloqueios, denúncias, limites antiabuso e retenção.

## Restrições

- Não migrar todos os fluxos em uma reescrita única.
- Não alterar políticas SQL ou schema como parte de simples trabalho visual.
- Não adicionar dependências/serviços pagos sem necessidade concreta.
- Não criar perfis fictícios que possam ser confundidos com usuários reais.
- Não remover o protótipo Python/Streamlit durante a fase inicial.
- Não habilitar cadastro público enquanto documentos legais, política server-side de senha e testes de segurança estiverem pendentes.
