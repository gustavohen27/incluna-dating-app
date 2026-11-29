# Teste real da API do Storage: bloqueio recíproco

Este teste cria duas contas temporárias no projeto Incluna, cria um perfil e uma foto pública para cada conta e usa sessões autenticadas independentes para baixar as fotos pelo endpoint real do Supabase Storage.

Ele verifica:
- Antes do bloqueio, cada conta consegue baixar a foto pública da outra.
- Quando A bloqueia B, B não consegue baixar a foto de A e A não consegue baixar a foto de B.
- Quando B bloqueia A, a mesma negação acontece nos dois sentidos.

O teste não usa URLs assinadas: elas são credenciais temporárias e podem continuar funcionando até expirar mesmo após um bloqueio. O teste exercita o acesso autenticado direto ao Storage, que é o caminho protegido pela policy RLS.

## Pré-requisitos

- Python e dependências do projeto instaladas: `pip install -r requirements.txt`
- Uma chave publishable e a service role key do projeto Incluna.
- Um código de convite válido. O trigger atual do projeto exige esse código ao criar qualquer usuário e o remove dos metadados após validá-lo.
- O teste deve ser executado somente quando for aceitável criar duas contas temporárias no projeto de produção. As contas e dados são removidos ao final.

## Windows PowerShell

Na raiz do repositório, configure as variáveis apenas na sessão atual do terminal:

```powershell
$env:SUPABASE_URL = "https://jgxkfuwucshbvfbexrtl.supabase.co"
$env:SUPABASE_PUBLISHABLE_KEY = "sb_publishable_..."
$env:SUPABASE_SERVICE_ROLE_KEY = "..."
$env:SUPABASE_INVITE_CODE = "..." # código válido obrigatório
$env:CONFIRM_PRODUCTION_TESTS = "YES"

python scripts/test_storage_reciprocal_block.py
```

Não coloque a service role key no código, no Git, no Streamlit, nem a envie pelo chat. Não use a chave service role como publishable key.

## Resultado esperado

O terminal deve mostrar seis linhas PASS: duas leituras iniciais permitidas e quatro leituras negadas após os bloqueios em cada direção. Ao final, deve aparecer:

`SUCCESS: authenticated Storage API enforced reciprocal blocking.`

Se ocorrer falha, o script tenta remover objetos, bloqueios, perfis e usuários temporários no bloco `finally`. Se aparecer `WARNING` de limpeza, não execute novamente antes de conferir o item indicado no Supabase.

## Limite do teste

O teste valida requisições autenticadas diretas ao Storage. Não valida a revogação de URLs assinadas que já tenham sido emitidas; por isso, o app deve continuar usando URLs assinadas de curta duração e evitar compartilhá-las fora do fluxo previsto.
