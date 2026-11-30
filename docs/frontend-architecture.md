# Arquitetura do frontend Incluna

**Status:** fundação Next.js e primeiro fluxo de onboarding implementados; validação local e testes HTTP/JWT pendentes.  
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

## Estado inicial

A pasta `frontend/` contém um esqueleto Next.js com TypeScript e uma primeira composição estática responsiva da página de descoberta. Não existe integração com Supabase, autenticação ou comportamento de produto nesta etapa. Os espaços de perfis, recomendações, matches e curtidas estão em estados vazios intencionais: o Incluna ainda não tem usuários e não foi lançado publicamente.

A interface inicial valida a estrutura e a hierarquia visual. O layout aprovado em 2026-11-30 passa a ser o padrão de referência: tema escuro; navegação e preferências na barra lateral esquerda; seletor Amizade/Romance no topo à direita; botão Perfil imediatamente ao lado; acesso às Configurações imediatamente à direita de Perfil; visualizador compacto centralizado; informações do perfil abaixo; Matches e Curtiram você no final. Mudanças futuras devem preservar essa composição, salvo decisão explícita do usuário.

## Estratégia de migração

1. Criar e validar a fundação visual independente do Streamlit.
2. Mapear contratos atuais de Auth, perfil, privacidade, consentimento, fotos e exclusão — ver `docs/auth-and-onboarding-contracts.md`.
3. Confirmar a proteção server-side do código de convite e a política de senha antes de habilitar cadastro no frontend.
4. Definir e testar a camada de acesso a dados do frontend sem expor segredos ou contornar RLS.
4. Migrar primeiro autenticação e onboarding, por etapas pequenas, com testes de autorização e isolamento. A primeira etapa do onboarding já está implementada com inserção autenticada sujeita à RLS existente.
5. Migrar perfil, privacidade e fotos; depois conectar descoberta às projeções públicas.
6. Manter o Streamlit como ferramenta temporária até que os fluxos equivalentes estejam validados no frontend.

## Restrições

- Não migrar todos os fluxos em uma reescrita única.
- Não alterar políticas SQL ou schema como parte de simples trabalho visual.
- Não adicionar dependências/serviços pagos sem necessidade concreta.
- Não criar perfis fictícios que possam ser confundidos com usuários reais.
- Não remover o protótipo Python/Streamlit durante a fase inicial.
