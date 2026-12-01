# Incluna frontend

## Identidade e créditos

**Projeto e marca:** Incluna  
**Créditos de desenvolvimento:** Gustavo Henrique

O Incluna é administrado nesta fase por pessoa física. A identificação civil completa fica restrita aos documentos legais e situações em que a identificação jurídica seja necessária; não deve ser reproduzida em créditos ou documentação técnica pública.

Frontend definitivo separado do protótipo Streamlit, usando Next.js App Router, React e TypeScript.

## Estado atual

- Login e cadastro integrados ao Supabase Auth por sessão SSR.
- Callback PKCE, confirmação pendente, tratamento de erro e logout implementados.
- A rota inicial exige autenticação e encaminha contas sem perfil para o onboarding.
- Onboarding básico coleta nome, idade, cidade, objetivo e estado de relacionamento.
- Página privada `/perfil` organiza campos em Basic, Personality, Appearance e Lifestyle, com subcategorias MBTI, Big Five e Outros sistemas. Os controles de visibilidade usam a RPC existente `update_my_visibility`.
- A página contém a grade assimétrica para até seis fotos, upload autenticado por rota server-side, consentimento geral e privacidade individual. O navegador envia o original; o backend valida formato real, bytes e pixels, aplica orientação EXIF, redimensiona, remove metadados e armazena somente JPEG privado.
- A barra superior contém o acesso a Messages, reservado para a futura implementação do chat global.
- A descoberta continua intencionalmente vazia: não há usuários reais, perfis públicos ou conversas no produto.

O protótipo Streamlit continua separado e não foi removido. Regras de negócio, consentimentos, autorização e segurança permanecem no backend/Supabase. Nenhuma migração SQL ou alteração de configuração remota foi feita para criar a página de perfil.

## Requisitos

- Node.js 22.6 ou superior (ESM e TypeScript nativo para os testes)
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
npm run test:image
npm run build
```

## Rotas atuais

- `/login` — login.
- `/cadastro` — cadastro experimental com convite e consentimentos legais.
- `/cadastro/confirmacao` — confirmação pendente.
- `/auth/callback` — callback PKCE.
- `/auth/erro` — erros de autenticação.
- `/onboarding` — criação do perfil básico após login.
- `/perfil` — visualização do próprio perfil, organização hierárquica de campos, controles individuais de visibilidade e galeria de até seis fotos.
- `/configuracoes` — configurações da conta e fluxo autenticado de autoexclusão via Edge Function `delete-account`.
- `/termos` e `/privacidade` — documentos legais preliminares, ainda sujeitos a revisão jurídica e validação operacional.
- `/` — área principal de descoberta, ainda vazia.

## Layout padrão aprovado

O layout escuro atual é a referência padrão. Preferências permanecem na barra lateral esquerda; no canto superior direito ficam o seletor Amizade/Romance, Messages, Perfil e Configurações, nessa ordem. O visualizador permanece centralizado, com informações abaixo e Matches/Curtiram você no final. Mudanças nessa composição exigem decisão explícita.

## Upload e processamento de fotos

- `POST /api/profile-photos` aceita uma imagem por requisição, autenticada pela sessão SSR do Supabase.
- O backend exige consentimento ativo e perfil próprio; não usa `service_role` nem segredo privilegiado.
- Sharp valida JPEG/PNG/WebP pelo conteúdo, rejeita animações, arquivos inválidos e imagens acima dos limites de pixels/dimensões, reorienta via EXIF e reencoda JPEG sem metadados.
- O limite de seis fotos continua imposto pelos triggers existentes no Supabase, inclusive sob concorrência.
- O cliente não envia arquivos diretamente ao Storage. O processamento no navegador foi removido como controle de segurança.
- As fotos do perfil são entregues por `GET /api/profile-photos/[photoId]`, que verifica o usuário, a sessão ativa, a titularidade e as permissões do Storage em cada solicitação. A resposta usa `private, no-store`; a página não gera URLs assinadas compartilháveis.
- Consulte `docs/server-side-photo-processing.md` para os limites e testes pendentes.

## Segurança e privacidade

- O servidor revalida a identidade com Supabase Auth.
- Ações de alteração de visibilidade usam a RPC existente; o cliente não escreve diretamente na coluna `visibility`.
- Os cinco campos básicos começam privados quando não há uma configuração explícita.
- Nenhuma chave `service_role`, secret key ou código de convite pode ser enviado ao navegador.
- O cadastro permanece experimental: `/termos` e `/privacidade` estão publicados apenas como rascunhos de trabalho, ainda sujeitos a revisão jurídica e validação operacional. A política server-side de senha também precisa ser confirmada antes de qualquer lançamento público.

## Próximas etapas

1. Validar localmente a página de perfil, a organização dos campos e os controles de visibilidade.
2. Implementar edição dos valores de perfil com as opções existentes em `tipos.py`, mantendo os IDs de `profile_schema.py`.
3. Migrar os campos opcionais com seus consentimentos individuais.
4. Integrar a galeria ao fluxo de fotos já protegido (titularidade, consentimento, limite e privacidade).
5. Conectar filtros de descoberta somente às projeções públicas e RPCs autorizadas.
6. Implementar o chat global depois de definir seus contratos de segurança, bloqueio, denúncia e retenção.
