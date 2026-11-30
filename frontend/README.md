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

## Próximas etapas

1. Refinar a experiência visual e a navegação com base na especificação do produto.
2. Definir contratos de frontend para autenticação e perfil sem duplicar regras do backend.
3. Integrar Supabase Auth com sessões seguras e fluxo de onboarding.
4. Implementar a página de perfil e os controles de privacidade/consentimento usando as operações já existentes ou contratos revisados.
5. Conectar descoberta somente às projeções públicas e RPCs autorizadas.
