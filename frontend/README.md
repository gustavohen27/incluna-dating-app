# Incluna frontend

Frontend separado do protótipo Streamlit, usando Next.js App Router, React e TypeScript.

## Estado atual

Esta pasta contém apenas a fundação visual da interface de descoberta. É uma composição estática para validar hierarquia, identidade visual e responsividade.

- Não há integração com Supabase.
- Não há autenticação nem cadastro nesta interface.
- Não há usuários reais nem perfis reais exibidos.
- Não há botões de ação que finjam executar curtidas, matches ou filtros.
- Nenhum dado de demonstração representa uma pessoa real.

O protótipo Streamlit continua separado e não foi removido. As regras de negócio e segurança existentes permanecem no backend/Supabase.

## Requisitos

- Node.js 20.9 ou superior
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
