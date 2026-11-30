# Incluna frontend

Frontend separado do protótipo Streamlit, usando Next.js App Router, React e TypeScript.

## Estado atual

Esta pasta contém apenas a fundação visual da interface de descoberta. É uma composição estática para validar hierarquia, identidade visual e responsividade.

- A fundação inicial de autenticação Supabase SSR está implementada, mas ainda não foi validada localmente.
- As telas de login e cadastro existem; a integração com dados de perfil e onboarding ainda não foi implementada.
- Não há usuários reais nem perfis reais exibidos.
- Não há botões de ação que finjam executar curtidas, matches ou filtros.
- Nenhum dado de demonstração representa uma pessoa real.

O protótipo Streamlit continua separado e não foi removido. As regras de negócio e segurança existentes permanecem no backend/Supabase.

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

Para validar a compilação:

```bash
npm run build
```

## Layout padrão aprovado

O layout escuro atual é a referência padrão. Preferências permanecem na barra lateral esquerda; no canto superior direito ficam o seletor Amizade/Romance, Perfil e, imediatamente à direita de Perfil, o acesso às Configurações. O visualizador permanece centralizado, com informações abaixo e Matches/Curtiram você no final. Mudanças nessa composição exigem decisão explícita.

## Próximas etapas

1. Mapear os contratos atuais de Auth, onboarding, perfil, privacidade, consentimento, fotos e exclusão.
2. Definir uma camada de acesso a dados para Next.js sem reutilizar módulos acoplados ao Streamlit.
3. Integrar Supabase Auth com sessões seguras e fluxo de onboarding.
4. Implementar perfil e controles de privacidade/consentimento usando operações já existentes ou contratos revisados.
5. Conectar descoberta somente às projeções públicas e RPCs autorizadas.


## Autenticação (primeiro corte)

A fundação SSR do Supabase está implementada com versões fixadas de `@supabase/ssr` e `@supabase/supabase-js`. Foram adicionadas as rotas:

- `/login`
- `/cadastro`
- `/cadastro/confirmacao`
- `/auth/callback`
- `/auth/erro`

Também existem clientes Supabase separados para navegador e servidor e um `middleware.ts` compatível com Next.js 15 para atualizar/validar claims da sessão. O middleware não protege ainda a página de descoberta: não há onboarding implementado e o app continua sem usuários.

### Configuração local

1. Copie `.env.example` para `.env.local` e preencha URL do projeto, publishable key e URL local.
2. No Supabase Dashboard, adicione `http://localhost:3000/auth/callback` à lista de Redirect URLs permitidos antes de testar confirmação de e-mail. Nenhuma configuração remota foi alterada.
3. Execute `npm install` para gerar/atualizar `package-lock.json`.
4. Execute `npm run lint` e `npm run build`.

O cadastro exige código de convite, senha mínima de 12 caracteres, declaração de maioridade e aceites legais. O convite é enviado somente no pedido de cadastro para ser validado pelo trigger server-side; nunca é salvo no frontend como segredo. A versão legal atual ainda é draft e o cadastro é experimental, não uma liberação pública.

O fluxo de login/cadastro não foi testado contra Auth real nesta etapa. A instalação e os testes locais precisam ser executados antes de considerar a fundação validada.
