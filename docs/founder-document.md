# Incluna — Documento do fundador

**Status:** rascunho de trabalho  
**Última atualização:** 2026-11-30  
**Objetivo:** preservar as decisões fundamentais do produto e orientar escolhas futuras. Este documento não substitui revisão jurídica, pesquisa com usuários ou decisões ainda não tomadas.

## 1. Identidade e missão

**Nome do produto:** Incluna  
**Proposta central:** uma plataforma para criar conexões humanas significativas, oferecendo espaço equivalente para amizade e relacionamentos amorosos.

**Missão de trabalho:** ajudar pessoas a encontrar conexões compatíveis por meio de personalidade, valores, interesses, estilo de vida e preferências, respeitando a autonomia e a privacidade de cada pessoa.

A formulação final da missão e uma eventual frase institucional ainda precisam ser aprovadas pelo fundador.

## 2. Administração e créditos

- **Nome público de autoria e desenvolvimento:** Gustavo Henrique.
- **Marca e nome do projeto:** Incluna.
- **Operação nesta fase:** administrado diretamente por pessoa física, sem pessoa jurídica ou CNPJ.
- A identificação civil completa deve ficar restrita aos documentos legais e às situações em que seja necessária para identificar juridicamente o controlador ou fornecedor. Não deve ser repetida em créditos, documentação técnica ou materiais institucionais.

## 2. Filosofia do produto

- Amizade e relacionamento amoroso são objetivos igualmente legítimos desde o início.
- A compatibilidade deve considerar personalidade, valores, interesses, estilo de vida e preferências.
- Um único sistema geral de compatibilidade atende aos diferentes objetivos de conexão; o objetivo declarado pode orientar filtros e recomendações, mas não cria uma pontuação separada.
- Aparência física pode ser usada como filtro, mas não aumenta nem reduz a pontuação geral de compatibilidade.
- Big Five deve ser tratado como o modelo de personalidade com maior sustentação empírica entre os modelos previstos. MBTI, Eneagrama, Socionics, Tritype e outros podem complementar a experiência, sem serem apresentados como cientificamente equivalentes.
- Não haverá ranking público de beleza.
- Nenhuma informação de perfil deve ser exposta publicamente sem escolha explícita da pessoa.
- Um match representa interesse mútuo; não concede acesso a informações privadas nem privilégios especiais de visualização.
- A monetização deve ser sustentável e não explorar usuários nem atrapalhar a descoberta de conexões.

## 3. Público-alvo

**Público inicial confirmado:** adultos com 18 anos ou mais que procuram amizade, relacionamento amoroso ou outras conexões compatíveis.

**Ainda a definir:** recorte geográfico inicial, estratégia de lançamento, segmentos prioritários, necessidades de acessibilidade e critérios de entrada da comunidade.

## 4. Diferenciais pretendidos

- Amizade e romance tratados com a mesma importância.
- Descoberta orientada por compatibilidade, não apenas por aparência.
- Preferências e características de perfil organizadas em categorias amplas.
- Controles individuais de privacidade por campo.
- Fotos privadas por padrão, com autorização separada para armazenamento/processamento e decisão individual de publicação.
- Bloqueio, denúncia e controles de segurança integrados ao produto.

Esses diferenciais são objetivos de produto; não devem ser anunciados como plenamente disponíveis antes de cada funcionalidade estar implementada e validada.

## 5. Funcionalidades

### Núcleo planejado
- Cadastro e autenticação para maiores de 18 anos.
- Criação e edição de perfil.
- Campos de perfil organizados em informações básicas, personalidade, aparência e estilo de vida.
- Controles de visibilidade público/privado por campo.
- Consentimentos separados para dados sensíveis e para armazenamento/processamento de fotos.
- Descoberta de perfis e filtros que respeitem os dados autorizados.
- Curtidas, matches, bloqueios e denúncias.
- Gestão de fotos, com privacidade por padrão.

### Futuras ou ainda em planejamento
- Página dedicada de perfil e configurações.
- Carrossel de perfis recomendados e interface principal de descoberta com cartões.
- Indicadores de compatibilidade apresentados com transparência e sem falsa precisão.
- Chat após match, a ser planejado separadamente.
- Perguntas personalizadas e expansão dos critérios de compatibilidade.

## 6. Monetização

**Princípio confirmado:** monetização híbrida ou outras fontes de receita podem ser consideradas, desde que sustentáveis, transparentes e não prejudiquem a finalidade central do produto.

**Ainda não decidido:** quais recursos serão gratuitos ou pagos, limites de uso, assinatura, compras avulsas, publicidade ou comércio interno. Nenhum modelo deve ser implementado sem avaliar impacto sobre confiança, privacidade e qualidade das conexões.

## 7. Privacidade, segurança e confiança

- Privacidade por padrão para campos e fotos.
- Projeções públicas devem usar allowlist explícita no backend; a interface não pode ser a única barreira de privacidade.
- Regras de autenticação, autorização, consentimento, bloqueio e exclusão devem ser aplicadas no backend/banco.
- Consentimentos devem ser específicos, registráveis e revogáveis.
- Revogar o consentimento de fotos torna as fotos privadas e bloqueia novos envios; isso não recolhe arquivos já baixados nem invalida retroativamente cópias externas.
- Denúncias e registros de segurança devem ter acesso restrito e retenção documentada.
- A exclusão de conta deve remover os dados abrangidos pelo procedimento, respeitando retenções justificadas e obrigações legais.
- O produto deve ser revisado juridicamente antes de lançamento público, especialmente quanto a dados sensíveis, retenção, transferência internacional e tratamento de fotos após revogação.

## 8. Princípios técnicos

- Construir gradualmente, com custo proporcional ao estágio do produto.
- Manter regras de negócio, validações, permissões e operações no backend ou em módulos reutilizáveis, nunca exclusivamente em componentes de Streamlit.
- Streamlit é uma interface temporária de validação; a arquitetura deve permitir futura migração para Next.js, React e TypeScript sem reescrever as regras do produto.
- Preferir contratos estáveis de backend, funções e RPCs reutilizáveis.
- Evitar microserviços, serviços pagos e abstrações prematuras.
- Testar sucesso, falhas, permissões, concorrência e isolamento entre contas.

## 9. Estado do projeto em 30/11/2026

- Protótipo em Python/Streamlit.
- Supabase utilizado para autenticação, banco de dados e Storage.
- Fundamentos implementados para visibilidade privada por padrão, projeção pública controlada, consentimentos e fotos privadas por padrão.
- Teste HTTP autenticado do ciclo de consentimento de fotos concluído com 18 verificações aprovadas.
- O projeto ainda é um protótipo e não está pronto para lançamento público. Moderação, revisão jurídica, experiência de descoberta, testes de compatibilidade e outras verificações de produção continuam pendentes.

## 10. Próximas decisões e planejamento

1. Definir a missão e a mensagem institucional finais.
2. Definir o público e a região do primeiro lançamento.
3. Especificar a experiência de descoberta responsiva, sem acoplar regras ao Streamlit.
4. Construir uma página dedicada de perfil e privacidade.
5. Validar filtros, compatibilidade e matches com contas de teste.
6. Definir processo operacional de moderação e resposta a denúncias.
7. Revisar juridicamente os documentos e práticas de dados antes de qualquer lançamento público.
8. Definir modelo de monetização somente após validar a proposta central e a experiência.

---

**Regra de manutenção:** quando uma decisão for aprovada, atualize este documento e identifique-a como confirmada. Não transforme hipótese ou sugestão em decisão do fundador sem aprovação explícita.
