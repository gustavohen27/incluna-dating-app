# Incluna frontend

Frontend definitivo separado do protótipo Streamlit, usando Next.js App Router, React e TypeScript.

## Estado atual

- Login e cadastro integrados ao Supabase Auth por sessão SSR.
- Callback PKCE, confirmação pendente, tratamento de erro e logout implementados.
- A rota inicial exige autenticação e encaminha contas sem perfil para o onboarding.
- Onboarding básico coleta nome, idade, cidade, objetivo e estado de relacionamento.
- Página privada `/perfil` organiza campos em Basic, Personality, Appearance e Lifestyle, com subcategorias MBTI, Big Five e Outros sistemas. Os controles de visibilidade usam a RPC existente `update_my_visibility`.
- A página contém a estrutura visual da grade assimétrica para até seis fotos: foto principal quadrada ocupando 2×2 células no canto superior esquerdo e cinco posições menores ao redor, para a direita e para baixo. Os espaços ainda são placeholders; upload e exibição de imagens não foram conectados.
- A barra superior contém o acesso a Messages, reservado para a futura implementação do chat global.
- A descoberta continua intencionalmente vazia: não há usuários reais, perfis públicos ou conversas no produto.

O protótipo Streamlit continua separado e não foi removido. Regras de negócio, consentimentos, autorização e segurança permanecem no backend/Supabase. Nenhuma migração SQL ou alteração de configuração remota foi feita para criar a página de perfil.

## Requisitos

- Node.js 22 ou superior
- npm

## Executar localmente

Na pasta `frontend`:

```bash
npm install
npm run dev
```

Abra http://localhost:3000.

Para validar:

```bash
npm run lint
npm run build
```

## Rotas atuais

- `/login` — login.
- `/cadastro` — cadastro experimental com convite e consentimentos legais.
- `/cadastro/confirmacao` — confirmação pendente.
- `/auth/callback` — callback PKCE.
- `/auth/erro` — erros de autenticação.
- `/onboarding` — criação do perfil básico após login.
- `/perfil` — visualização do próprio perfil, organização hierárquica de campos, controles individuais de visibilidade e estrutura visual da futura galeria de seis fotos.
- `/` — área principal de descoberta, ainda vazia.

## Layout padrão aprovado

O layout escuro atual é a referência padrão. Preferências permanecem na barra lateral esquerda; no canto superior direito ficam o seletor Amizade/Romance, Messages, Perfil e Configurações, nessa ordem. O visualizador permanece centralizado, com informações abaixo e Matches/Curtiram você no final. Mudanças nessa composição exigem decisão explícita.

## Segurança e privacidade

- O servidor revalida a identidade com Supabase Auth.
- Ações de alteração de visibilidade usam a RPC existente; o cliente não escreve diretamente na coluna `visibility`.
- Os cinco campos básicos começam privados quando não há uma configuração explícita.
- Nenhuma chave `service_role`, secret key ou código de convite pode ser enviado ao navegador.
- O cadastro permanece experimental: os documentos legais ainda estão em versão draft e a política server-side de senha precisa ser confirmada antes de qualquer lançamento público.

## Próximas etapas

1. Validar localmente a página de perfil, a organização dos campos e os controles de visibilidade.
2. Implementar edição dos valores de perfil com as opções existentes em `tipos.py`, mantendo os IDs de `profile_schema.py`.
3. Migrar os campos opcionais com seus consentimentos individuais.
4. Integrar a galeria ao fluxo de fotos já protegido (titularidade, consentimento, limite e privacidade).
5. Conectar filtros de descoberta somente às projeções públicas e RPCs autorizadas.
6. Implementar o chat global depois de definir seus contratos de segurança, bloqueio, denúncia e retenção.
