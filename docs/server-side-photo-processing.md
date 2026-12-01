# Processamento de fotos no backend Next.js

## Fluxo

1. O navegador envia o arquivo original para `POST /api/profile-photos`; não normaliza nem faz upload direto ao Storage.
2. A rota usa o cliente Supabase SSR com cookies da sessão e confirma a identidade por `auth.getUser()`.
3. A rota exige consentimento ativo, perfil próprio e espaço disponível na galeria.
4. O módulo `lib/profile-image.ts` valida o formato real, dimensões e quantidade de pixels, rejeita animações e arquivos inválidos, aplica orientação EXIF, redimensiona para até 1080 × 1080, remove metadados ao reencodar e limita a saída a 2 MiB.
5. O servidor envia somente JPEG normalizado ao bucket privado `photos`, usando a sessão do próprio usuário. Nenhuma chave privilegiada é usada.
6. O registro de metadados é criado como privado. Se a inserção falhar, o servidor tenta remover o objeto recém-enviado.
7. Os triggers existentes do banco continuam sendo a autoridade final para o limite concorrente de seis objetos e seis metadados por perfil.

## Limites e implantação

- Uma imagem por requisição, até 2 MiB, para manter o corpo multipart abaixo de limites comuns de plataformas serverless.
- A interface pode selecionar várias imagens, mas envia uma por vez e informa se apenas parte do lote foi concluída.
- A rota usa runtime Node.js porque Sharp depende de Node-API nativa; o projeto requer Node.js 22.
- A dependência Sharp está fixada em versão exata no `package.json`. O `package-lock.json` deve ser gerado com `npm install` no ambiente do projeto e versionado.
- Nenhuma migração, política ou configuração remota do Supabase é necessária para esse fluxo.

## Validação pendente

- Executar `npm install` para gerar o lockfile.
- Executar `npm run lint`, `npm run test:image` e `npm run build`.
- Testar por HTTP com uma conta descartável: upload válido, arquivo corrompido, formato não permitido, dimensões/pixels excessivos, falta de consentimento, sessão ausente, limite de seis fotos e falha de inserção/limpeza.
- Confirmar no Storage que somente JPEG reencodado foi armazenado e que metadados EXIF não persistem.

Nenhum teste de produção deve usar perfis ou fotos de usuários reais. Não habilitar upload direto pelo navegador como caminho alternativo.
