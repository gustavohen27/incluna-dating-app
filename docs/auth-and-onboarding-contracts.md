# Contratos de autenticação e onboarding — Incluna

**Status:** autenticação SSR implementada; primeiro onboarding obrigatório implementado no Next.js, pendente de validação local e teste HTTP/JWT.  
**Branch:** `security/profile-photo-integration`  
**Data:** 2026-11-30

## 1. Objetivo

Migrar autenticação e onboarding do protótipo Streamlit para o frontend Next.js sem transferir regras de segurança para componentes React, sem expor segredos e sem enfraquecer as proteções já aplicadas no Supabase.

O Incluna ainda não tem usuários e não foi lançado publicamente. Os fluxos descritos aqui são contratos para implementação e testes controlados.

## 2. Autenticação existente

### Cadastro de conta

O protótipo chama Supabase Auth `sign_up` com:
- e-mail;
- senha;
- metadados de cadastro: `adult_declaration`, `terms_accepted`, `privacy_accepted`, `terms_version` e `invite_code`.

A interface Streamlit exige senha com pelo menos 12 caracteres e compara o código de convite com `st.secrets["INVITE_CODE"]` antes de chamar Auth. Essa validação da interface não pode ser copiada literalmente para o navegador: o código de convite jamais deve ser enviado como variável pública ou incluído no bundle.

O Auth Hook `public.incluna_before_user_created(event)` valida no servidor a declaração de maioridade, o aceite dos Termos e da Política de Privacidade e a presença de uma versão dos documentos. O trigger `capture_signup_consent_events` registra os três eventos no ledger privado `private.consent_events`.

**Convite — proteção server-side confirmada:** a tabela `private.invite_config` armazena somente o hash SHA-256 do código. O trigger ativo `enforce_invite_code_trigger` executa `private.enforce_invite_code()` como `BEFORE INSERT ON auth.users`, rejeita códigos ausentes/incorretos e remove `invite_code` de `raw_user_meta_data` antes de persistir o usuário. Portanto, a regra não depende da interface Streamlit e continuará protegida contra chamadas diretas à API Auth. O frontend pode enviar o código no pedido de cadastro, mas nunca deve embutir o código válido nem o hash no cliente.

A política de senha de 12 caracteres ainda precisa ser confirmada na configuração do Supabase Auth; atualmente o mínimo está visível no formulário Streamlit, o que por si só não é uma garantia server-side.

### Login e logout

- Login atual: `sign_in_with_password({ email, password })`.
- Logout atual: `auth.sign_out()`.
- O protótipo mantém o usuário e o cliente em `st.session_state` e revalida a sessão no início da execução.
- O Next.js não deve reproduzir `st.session_state`. Deve usar sessão SSR em cookies, com clientes Supabase separados para browser e servidor, criados por requisição no servidor.
- Em código server-side, não confiar em `getSession()` para autorizar acesso. Validar os claims/JWT conforme a documentação atual do Supabase e usar `getUser()` quando for necessária revalidação da identidade junto ao Auth.

### Confirmação de e-mail

O Streamlit aceita os dois resultados possíveis de `sign_up`: sessão imediata quando confirmação não é exigida, ou solicitação pendente quando o Supabase exige confirmação de e-mail.

O Next.js precisará de uma rota de callback que valide/exchange o token de confirmação e grave a sessão nos cookies. O comportamento exato depende da configuração atual de confirmação de e-mail e dos templates Auth do projeto; não alterar essas configurações sem autorização.

## 3. Consentimentos do cadastro

O formulário de criação de conta exige:
- declaração de ter 18 anos ou mais;
- aceite dos Termos de Uso;
- aceite da Política de Privacidade.

O Auth Hook valida essas três declarações e a versão documental antes da criação da conta. O trigger grava eventos separados para maioridade, Termos e Privacidade. Metadados de usuário são usados aqui como entrada do fluxo de consentimento, nunca como fonte de autorização/RLS.

Versão registrada pelo frontend Next.js: `2026-12-draft-1`. O protótipo Streamlit legado ainda mantém seu próprio texto/versão preliminar em `legal.py` (`2026-11-draft-6`) e não deve ser considerado sincronizado com as páginas legais do frontend. Os textos permanecem rascunhos; não apresentar o fluxo como pronto para lançamento público até revisão e aprovação dos documentos.

## 4. Onboarding de perfil existente

Após autenticação, o protótipo verifica se a conta já possui linha em `public.people`. Se não possuir, apresenta o onboarding.

Campos obrigatórios no formulário atual:
- Name;
- Age (18+);
- City;
- Looking for;
- Relationship status.

Os demais campos de personalidade, aparência e estilo de vida são opcionais. O esquema e os IDs estáveis estão em `profile_schema.py`; os rótulos e opções atuais estão em `tipos.py`. Preservar os IDs e os rótulos persistidos, sem recriar identificadores a partir de texto traduzido.

A primeira etapa do onboarding Next.js coleta Name, Age, City, Looking for e Relationship status. City é texto livre (2–100 caracteres) para não restringir o produto a uma lista arbitrária de cidades; os demais valores preservam exatamente as opções persistidas do protótipo. A Server Action valida os campos no servidor e insere somente `data` em `public.people`, sem aceitar `user_id` do navegador. A coluna `user_id` usa `auth.uid()` como default e a política `insert own profile` exige `user_id = auth.uid()` e `account_can_write()`. A leitura é sempre limitada à linha do usuário autenticado. O layout aprovado de descoberta só é renderizado depois da autenticação e da existência do próprio perfil.

## 5. Consentimentos opcionais de perfil

Gender, Interested in, Religion e Sexuality exigem decisões de consentimento separadas quando a pessoa quiser fornecer e utilizar esses dados. Sem consentimento, o protótipo remove os valores do objeto enviado. As decisões são registradas por `record_profile_consent`; revogar remove o valor e sua configuração de visibilidade.

A integração deve preservar a natureza opcional desses campos e não tratar a ausência como resposta negativa.

## 6. Fotos no onboarding

O envio de fotos é opcional. Se houver fotos, o fluxo exige duas confirmações distintas:
1. declaração de titularidade/representação da própria pessoa;
2. autorização para armazenamento e processamento das fotos.

O backend registra o consentimento de fotos antes do upload, aplica limite de seis fotos, normaliza as imagens e usa o bucket privado `photos`. As fotos e seus metadados começam privados. A publicação de cada foto é uma decisão separada, sujeita às regras existentes de consentimento e Storage.

Não implementar upload no primeiro corte da autenticação. Primeiro estabilizar login, confirmação de e-mail e criação básica do perfil; depois migrar fotos com testes HTTP/JWT próprios.

## 7. Arquitetura Next.js proposta

- Dependências oficiais: `@supabase/supabase-js` e `@supabase/ssr`, com versões fixadas e lockfile versionado.
- Cliente browser: apenas para operações explicitamente necessárias em Client Components.
- Cliente server: cookies da requisição atual em Server Components, Server Actions e Route Handlers.
- Middleware/Proxy de atualização de sessão: seguir a convenção compatível com a versão Next.js instalada e a documentação Supabase atual. O projeto está em Next.js 15.5.6; não copiar automaticamente arquivos `proxy.ts` destinados a versões mais novas sem verificar compatibilidade.
- Callback de confirmação de e-mail: validar token/OTP e estabelecer a sessão via cliente server-side.
- Ações de autenticação: validação de formato e mensagens amigáveis no servidor; validação crítica de consentimentos e convite continua no Supabase.
- Variáveis públicas permitidas: URL do projeto e publishable key. Nunca usar `service_role`, secret key ou código de convite em variáveis `NEXT_PUBLIC_*`.

Variáveis esperadas:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

Segredos de servidor, se forem realmente necessários, permanecem sem prefixo `NEXT_PUBLIC_`. Não criar um segundo mecanismo de autorização paralelo ao Auth Hook/RLS.

## 8. Implementação inicial registrada\n\nForam adicionados os clientes SSR de navegador/servidor, middleware compatível com Next.js 15, Server Actions de login/cadastro/logout, callback PKCE, páginas de login/cadastro/confirmacão/erro e variáveis de ambiente de exemplo. O cadastro envia os metadados exigidos pelo Auth Hook e o código de convite para o trigger ativo; a validação crítica permanece server-side.\n\nO middleware atualiza/valida claims, mas não redireciona a página de descoberta nem carrega perfis. A autenticação ainda precisa ser validada localmente e com testes HTTP controlados.\n\n## 9. Sequência de implementação

1. Instalar e fixar as dependências SSR, gerando lockfile.
2. Criar clientes browser/server e camada de sessão compatíveis com Next.js 15.5.6.
3. Implementar páginas de login, cadastro e estados de confirmação pendente.
4. Implementar callback de confirmação de e-mail e logout.
5. Testar sessão, renovação, acesso anônimo e rotas protegidas sem consultar dados de perfil.
6. Implementar onboarding básico sem fotos.
7. Validar criação e isolamento de perfil com contas descartáveis.
8. Migrar consentimentos opcionais e, em etapa separada, o fluxo de fotos.

## 10. Condições antes de habilitar cadastro no frontend

- Preservar o trigger server-side de convite e testar códigos ausentes/incorretos/corretos pela API Auth.
- Confirmar a política de senha no Supabase Auth, não apenas no formulário.
- Definir os URLs permitidos de callback/redirect no Auth.
- Revisar e aprovar os documentos legais e substituir a versão draft antes de qualquer lançamento público.
- Criar testes HTTP/JWT para os fluxos novos; não considerar testes unitários ou testes simulados de SQL como substitutos.

## 11. Fora do escopo desta etapa

Nenhuma alteração SQL, configuração do Supabase Auth, trigger, Auth Hook, política RLS, Storage ou segredo de produção foi feita ou está autorizada por este mapeamento.
\n\n## 12. Primeiro corte do onboarding Next.js\n\nImplementados `frontend/app/onboarding/page.tsx` e `actions.ts`, com verificação server-side de identidade, prevenção de perfil duplicado, validação de dados no servidor e inserção sujeita à RLS existente. A rota `/` redireciona visitantes sem sessão para `/login` e contas autenticadas sem perfil para `/onboarding`. Fotos e consentimentos opcionais de Gender, Interested in e Religion permanecem fora deste primeiro corte. Nenhuma alteração SQL ou de configuração remota foi feita.\n

## 13. Página privada de perfil no Next.js

A rota `/perfil` foi adicionada para exibir somente os dados da própria linha em `public.people`. Ela consulta `data` e `visibility` filtrando por `user_id` da sessão revalidada. Se não existir perfil, redireciona ao onboarding.

A primeira versão permite alterar individualmente a visibilidade de Name, Age, City, Looking for e Relationship status. Cada ação chama a Server Action e a RPC existente `update_my_visibility(p_settings jsonb)`; o navegador não escreve diretamente na coluna `visibility`. Cada chamada envia apenas a chave alterada, preservando a atualização parcial atômica do backend. Chaves ausentes continuam efetivamente privadas.

Campos opcionais que exigem consentimento (Gender, Interested in e Religion), fotos e edição dos valores do perfil ainda não fazem parte desta página. Não houve alteração SQL, de RLS ou de configuração remota nesta etapa. O uso real da RPC pelo novo frontend ainda precisa ser testado localmente com uma conta de teste antes de considerar a integração validada.


## 14. Edição de valores do perfil no Next.js — 2026-11-30

A página privada de perfil agora tem controles de edição individuais. O catálogo em `frontend/lib/profile-fields.ts` espelha os rótulos, IDs e opções de `tipos.py`/`profile_schema.py` para os campos básicos, personalidade, aparência e estilo de vida. Nome e cidade são texto livre; idade é numérica; os demais campos usam opções controladas. Campos opcionais podem ser limpos ou receber `Don't know`.

Gender, Interested in e Religion continuam fora da edição genérica e dependem do fluxo separado de consentimento individual.

**Persistência ainda bloqueada por revisão:** a Server Action chama a RPC `update_my_profile_field`, mas essa função ainda não existe no banco de produção. O arquivo `supabase/manual_sql/20261130_profile_field_editing.sql` é somente uma proposta para revisão; não foi executado. A RPC proposta valida o ID e as opções no banco, bloqueia a linha do próprio perfil e altera uma única chave JSONB atomicamente. Ao limpar um campo opcional, remove o valor e redefine sua visibilidade para privada. Nenhuma alteração Supabase foi feita nesta etapa.

Antes de habilitar o salvamento, revisar o SQL, aprová-lo explicitamente, aplicá-lo e testar com contas descartáveis por HTTP/JWT, incluindo valores inválidos, campo opcional limpo, preservação de outros campos e isolamento entre contas.


## 14. Edição de valores do perfil no Next.js — 2026-11-30

A página privada de perfil agora contém controles de edição individuais. O catálogo em `frontend/lib/profile-fields.ts` espelha os rótulos, IDs estáveis e opções de `tipos.py`/`profile_schema.py` para os campos básicos, personalidade, aparência e estilo de vida. Nome e cidade são texto livre; idade é numérica; os demais campos usam opções controladas. Campos opcionais podem ser limpos ou receber `Don't know`.

Gender, Interested in e Religion continuam fora da edição genérica e dependem do fluxo separado de consentimento individual.

**Persistência pendente de aprovação:** a Server Action chama a RPC `update_my_profile_field`, mas essa função ainda não existe no banco de produção. O arquivo `supabase/manual_sql/20261130_profile_field_editing.sql` é somente uma proposta para revisão; não foi executado. A RPC proposta valida IDs e opções no banco, bloqueia a linha do próprio perfil e altera uma única chave JSONB atomicamente. Ao limpar um campo opcional, remove o valor e redefine sua visibilidade para privada. Os botões de salvamento permanecem desativados até a aprovação e aplicação da RPC. Nenhuma alteração Supabase foi feita nesta etapa.

Antes de habilitar o salvamento, revisar e aprovar o SQL, aplicá-lo e testar por HTTP/JWT com contas descartáveis: valores válidos e inválidos, limpeza de campo opcional, preservação dos demais campos e isolamento entre contas.
