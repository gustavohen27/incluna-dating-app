# Arquitetura do frontend Incluna

**Status:** fundação inicial criada; integração funcional ainda não iniciada.  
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

A interface inicial é uma validação de estrutura e hierarquia, não um compromisso de design final. O layout para telas pequenas ainda pode evoluir.

## Estratégia de migração

1. Criar e validar a fundação visual independente do Streamlit.
2. Mapear contratos atuais de Auth, perfil, privacidade, consentimento, fotos e exclusão.
3. Definir a camada de acesso a dados do frontend sem expor segredos ou contornar RLS.
4. Migrar uma área por vez e validar com testes de autorização e isolamento.
5. Manter o Streamlit como ferramenta temporária até que os fluxos equivalentes estejam validados no frontend.

## Restrições

- Não migrar todos os fluxos em uma reescrita única.
- Não alterar políticas SQL ou schema como parte de simples trabalho visual.
- Não adicionar dependências/serviços pagos sem necessidade concreta.
- Não criar perfis fictícios que possam ser confundidos com usuários reais.
- Não remover o protótipo Python/Streamlit durante a fase inicial.
