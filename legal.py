import re

# Keep each document version independent and aligned with the Next.js signup flow and Supabase guards.
# Keep the documents in draft until the consent flow and legal review are complete.
TERMS_VERSION = "2026-12-terms-draft-1"
PRIVACY_VERSION = "2026-12-privacy-draft-1"
PHOTO_CONSENT_VERSION = "2026-11-photo-1"

TERMS_TEXT = """
### 1. Sobre o Incluna e aceitação

O Incluna é uma plataforma online destinada a pessoas maiores de 18 anos que desejam conhecer outras pessoas para amizade, relacionamentos amorosos ou outras conexões compatíveis com seus interesses.

Ao criar um perfil, você declara que leu e aceita estes Termos de Uso e a Política de Privacidade. O serviço é atualmente gratuito e pode exigir um código de convite para a criação de contas.

O serviço é operado por Gustavo Henrique Silva de Souza, pessoa física, nesta fase do projeto. Para dúvidas, solicitações ou assuntos relacionados à sua conta e aos seus dados, entre em contato pelo e-mail incluna@protonmail.com.

### 2. Quem pode usar

- O Incluna é destinado exclusivamente a pessoas com 18 anos ou mais.
- No cadastro, você deve declarar que tem pelo menos 18 anos. Essa declaração não equivale a uma verificação documental ou biométrica de idade.
- Não utilize o serviço se tiver menos de 18 anos. Se identificarmos uma conta pertencente a uma pessoa menor de idade, poderemos restringir o acesso e tomar as medidas necessárias, inclusive excluir a conta e os dados, observadas as obrigações legais.

### 3. Conta e informações do perfil

- Cada pessoa deve utilizar uma única conta e manter informações verdadeiras e atualizadas.
- Não crie perfis falsos, não se passe por outra pessoa e não utilize fotos ou informações sem autorização.
- Você é responsável por proteger suas credenciais e comunicar qualquer uso não autorizado da conta.
- Os campos do perfil começam privados. Você pode controlar quais informações ficam públicas nas configurações disponíveis. Informações privadas não devem ser exibidas na descoberta de perfis.
- As fotos também começam privadas. A publicação de cada foto depende da configuração correspondente.

### 4. Regras de convivência

É proibido utilizar o Incluna para:
- assediar, ameaçar, perseguir, discriminar ou intimidar outras pessoas;
- aplicar golpes, solicitar dinheiro de forma fraudulenta ou praticar extorsão;
- criar perfis falsos, se passar por terceiros ou utilizar imagens sem autorização;
- compartilhar imagens íntimas sem consentimento, conteúdo sexual envolvendo menores ou material ilegal;
- coletar dados de usuários por meios automatizados, tentar acessar contas ou dados de terceiros, contornar controles de segurança ou explorar vulnerabilidades;
- praticar qualquer atividade ilegal ou que prejudique a segurança e a experiência de outras pessoas.

### 5. Conteúdo enviado por você

Você mantém os direitos sobre as fotos e informações que enviar. Você declara que tem os direitos ou as autorizações necessários para utilizar esse conteúdo.

Para fotos, o armazenamento e o processamento dependem de uma autorização específica, separada da escolha de publicar cada imagem. Você pode revogar essa autorização nas configurações do perfil. A revogação torna todas as suas fotos privadas e impede novos envios, mas não apaga automaticamente os arquivos armazenados. Você pode solicitar a exclusão das fotos pelo canal de contato indicado na Política de Privacidade ou excluir sua conta pelos recursos disponíveis na plataforma.

Não publique imagens de terceiros sem autorização. A exclusão do perfil inicia o procedimento de remoção dos dados e fotos associados, ressalvadas as hipóteses de retenção descritas na Política de Privacidade.

### 6. Funcionalidades e disponibilidade

O Incluna oferece recursos de criação de perfil, descoberta, filtros, curtidas, matches e ferramentas de segurança, como denúncia e bloqueio. A disponibilidade de funcionalidades pode mudar durante o desenvolvimento do serviço.

Não garantimos que você encontrará matches, amizades ou relacionamentos, nem que as informações fornecidas por outros usuários sejam verdadeiras.

### 7. Denúncias, bloqueios e moderação

Você pode denunciar perfis ou comportamentos pelo recurso disponível na plataforma ou pelo e-mail incluna@protonmail.com. Você também pode bloquear outros usuários.

As denúncias são acessíveis apenas às pessoas autorizadas a realizar atividades de segurança e moderação. Podemos analisar denúncias, restringir funcionalidades, remover conteúdo ou suspender e excluir contas quando necessário para proteger usuários, cumprir a lei ou aplicar estes Termos.

Até a conclusão da revisão jurídica e operacional, não há prazo específico de retenção aprovado e não existe autorização para exclusão automática desses registros. As denúncias permanecem armazenadas com acesso restrito; o prazo, os critérios de eliminação e as hipóteses de preservação serão definidos posteriormente, considerando as finalidades, obrigações legais e direitos dos titulares.

### 8. Gratuidade e alterações comerciais

O Incluna é atualmente gratuito. Se forem introduzidos recursos pagos, informaremos previamente as condições e não realizaremos cobranças sem a concordância expressa do usuário.

### 9. Segurança em encontros

O Incluna não realiza, neste momento, verificação de antecedentes nem garante a identidade ou a conduta de outros usuários. Tenha cautela ao conversar e ao marcar encontros presenciais. Prefira locais públicos, avise alguém de confiança e não envie dinheiro, documentos ou dados bancários a pessoas que conheceu pela plataforma.

Em situações de risco imediato, procure os serviços de emergência e as autoridades competentes.

### 10. Limites e direitos legais

O serviço pode passar por manutenção, alterações ou interrupções. Não garantimos disponibilidade ininterrupta ou ausência de falhas.

Nada nestes Termos exclui ou limita direitos que não possam ser afastados pela legislação aplicável, inclusive os direitos assegurados pela legislação de proteção de dados e pelo Código de Defesa do Consumidor.

### 11. Exclusão de conta e encerramento do serviço

Você pode solicitar a exclusão da sua conta pelos recursos disponibilizados na plataforma. O procedimento remove a identidade de autenticação, o perfil, as fotos e as relações de curtida e bloqueio abrangidas pelo fluxo de exclusão.

Denúncias podem ser preservadas pelo prazo descrito nestes Termos e na Política de Privacidade, com remoção dos vínculos com perfis excluídos quando aplicável. Outras informações poderão ser conservadas quando houver obrigação legal ou necessidade legítima de defesa de direitos.

Podemos suspender ou encerrar o serviço. Quando possível e apropriado, comunicaremos mudanças relevantes com antecedência.

### 12. Alterações, legislação e foro

Podemos atualizar estes Termos e comunicaremos mudanças relevantes pela plataforma ou por e-mail. A versão vigente e sua data serão informadas junto ao documento.

Aplicam-se as leis brasileiras. Fica assegurado ao usuário o foro de seu domicílio quando previsto pela legislação aplicável.
"""

PRIVACY_TEXT = """
### 1. Quem é responsável pelos dados

O controlador dos dados tratados pelo Incluna é Gustavo Henrique Silva de Souza, pessoa física que administra o projeto nesta fase. O canal para dúvidas, solicitações e exercício de direitos relacionados a dados pessoais é incluna@protonmail.com.

### 2. Quais dados podem ser tratados

Dependendo das funcionalidades utilizadas, podemos tratar:

- **Dados da conta:** endereço de e-mail, identificadores da conta e informações necessárias à autenticação. A senha é gerenciada pelo serviço de autenticação do Supabase; o Incluna não deve armazenar senhas em texto simples.
- **Dados do perfil:** nome, idade, cidade, o que você procura, situação e tipo de relacionamento, gênero, interesses, características de personalidade, aparência e estilo de vida que você preencher.
- **Dados sensíveis:** informações sobre convicção religiosa e informações que possam revelar aspectos da vida sexual ou orientação sexual, conforme os campos preenchidos. Esses dados exigem proteção reforçada e tratamento nas hipóteses permitidas pela LGPD.
- **Fotos:** imagens enviadas por você. O sistema processa as imagens e remove metadados incorporados, como informações de localização GPS, quando aplicável.
- **Dados de uso e segurança:** curtidas, matches, bloqueios, denúncias, preferências de busca, registros técnicos e informações necessárias para prevenir fraude, abuso e acessos não autorizados.
- **Declaração de idade:** a informação de que você declarou ter 18 anos ou mais. O Incluna não realiza, atualmente, verificação documental ou biométrica de idade.

Não solicite nem envie dados pessoais de terceiros nos campos do perfil.

### 3. Finalidades e bases legais

Utilizamos os dados para:
- criar e manter sua conta e disponibilizar as funcionalidades solicitadas, conforme a execução do contrato ou procedimentos preliminares relacionados;
- permitir a criação, configuração e exibição do perfil de acordo com suas escolhas de privacidade;
- operar descoberta, filtros, curtidas e matches;
- tratar denúncias, prevenir fraude, investigar abuso e proteger a plataforma e seus usuários, observadas as bases legais aplicáveis;
- cumprir obrigações legais e responder a solicitações legítimas de autoridades.

Dados pessoais sensíveis somente podem ser tratados nas hipóteses autorizadas pelo art. 11 da LGPD. Gênero, interesse em pessoas e religião são opcionais. O Incluna solicita uma decisão de consentimento separada para cada um desses campos. Quando o consentimento não é concedido, o valor correspondente não é armazenado no perfil. O consentimento para um campo não implica consentimento para os demais.

Você pode solicitar a revogação de um consentimento pelo e-mail indicado nesta Política ou pelos controles disponíveis no perfil. Quando a revogação de gênero, interesse ou religião for processada, o valor correspondente e sua visibilidade serão removidos do perfil. Quando você revogar a autorização específica para fotos, todas as fotos serão tornadas privadas e novos envios serão bloqueados. Os arquivos existentes não serão apagados automaticamente; a exclusão pode ser solicitada pelo canal de contato indicado nesta Política ou realizada com a exclusão da conta. A base legal e o prazo de retenção dos arquivos após a revogação devem ser confirmados na revisão jurídica antes da publicação definitiva desta Política.

Não vendemos dados pessoais nem os utilizamos para publicidade de terceiros.

### 4. Visibilidade e compartilhamento

- **Outros usuários:** podem visualizar somente os campos do perfil que você configurar como públicos e que sejam disponibilizados pela funcionalidade de descoberta. Campos privados não devem ser exibidos na descoberta.
- **Fotos:** dependem de autorização específica para armazenamento e processamento. Mesmo após autorizar, cada foto começa privada e só é disponibilizada a outros usuários quando você altera sua configuração para pública. A revogação da autorização torna todas as fotos privadas e bloqueia novos envios; os arquivos existentes não são apagados automaticamente e permanecem sujeitos às regras de retenção e exclusão desta Política.
- **Prestadores de serviço:** utilizamos Supabase para banco de dados, autenticação e armazenamento de fotos, e Streamlit Community Cloud para hospedagem da aplicação. Esses fornecedores podem tratar dados para prestar os serviços contratados.
- **Denúncias:** o conteúdo é acessível às pessoas autorizadas para segurança e moderação. Quando um perfil relacionado é excluído, os vínculos correspondentes podem ser removidos sem eliminar automaticamente o conteúdo da denúncia durante o período de retenção aplicável.
- **Autoridades:** dados poderão ser compartilhados quando exigido por lei, ordem judicial ou solicitação válida de autoridade competente.

Os prestadores podem processar dados em servidores localizados fora do Brasil. Transferências internacionais devem observar os requisitos e mecanismos previstos na LGPD e na regulamentação aplicável. As informações específicas sobre países, garantias e mecanismos de transferência precisam ser confirmadas com os fornecedores antes da publicação definitiva.

### 5. Retenção e exclusão

Mantemos dados enquanto forem necessários para fornecer o serviço, cumprir obrigações legais, proteger a plataforma ou exercer direitos.

Quando você solicita a exclusão da conta, o fluxo técnico remove a identidade de autenticação, o perfil, as fotos e as relações de curtida e bloqueio abrangidas pelo procedimento. A conclusão pode depender do processamento técnico dos serviços envolvidos.

**Denúncias:** até a conclusão da revisão jurídica e operacional, não há prazo específico de retenção aprovado e não existe autorização para exclusão automática. As denúncias permanecem armazenadas com acesso restrito. O prazo, os critérios de eliminação e as hipóteses de preservação serão definidos posteriormente, considerando as finalidades, obrigações legais e direitos dos titulares. A exclusão de uma conta não apaga automaticamente uma denúncia que precise ser preservada; os vínculos com perfis excluídos são removidos quando aplicável.

Prazos específicos para cópias de segurança e registros técnicos devem seguir as configurações efetivas dos fornecedores e serão informados quando confirmados. Não prometemos um prazo de eliminação de backups que ainda não tenha sido tecnicamente validado.

### 6. Seus direitos

Nos termos da LGPD, você pode solicitar, conforme aplicável:
- confirmação da existência de tratamento e acesso aos dados;
- correção de dados incompletos, inexatos ou desatualizados;
- anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desconformidade com a lei;
- portabilidade, observadas as regras da autoridade nacional;
- informação sobre compartilhamentos;
- informação sobre a possibilidade de não fornecer consentimento e suas consequências;
- revogação do consentimento, quando essa for a base legal utilizada.

Envie sua solicitação para incluna@protonmail.com. Responderemos nos prazos previstos na legislação aplicável. Você também pode apresentar petição à Autoridade Nacional de Proteção de Dados (ANPD).

### 7. Segurança da informação

Adotamos medidas técnicas e organizacionais para proteger contas, perfis e fotos, incluindo autenticação, controles de acesso no banco de dados, armazenamento privado de fotos, controles de visibilidade e processamento de imagens para remoção de metadados.

Nenhum sistema é totalmente livre de riscos. Se ocorrer incidente de segurança que possa acarretar risco ou dano relevante, serão adotadas as medidas de comunicação à ANPD e aos titulares nos termos da legislação e regulamentação aplicáveis.

### 8. Menores de idade

O Incluna é destinado exclusivamente a pessoas com 18 anos ou mais. O cadastro solicita uma declaração de maioridade, mas não há atualmente verificação documental ou biométrica de idade. Se identificarmos uma conta de menor, adotaremos medidas apropriadas, inclusive restrição ou exclusão da conta, observadas as obrigações legais.

### 9. Dados técnicos e sessão

A aplicação e os serviços de autenticação podem utilizar dados técnicos necessários para manter a sessão, proteger o acesso e garantir o funcionamento do serviço. Se forem adicionadas ferramentas de análise, publicidade ou rastreamento, esta Política deverá ser atualizada antes de sua utilização.

### 10. Atualizações desta Política

Esta Política pode ser atualizada para refletir mudanças no serviço, na legislação ou nas práticas de tratamento. Mudanças relevantes serão comunicadas pela plataforma ou por e-mail. A versão e a data de vigência devem ser preenchidas antes da publicação desta revisão.
"""

# Texts for the sign-up checkboxes
CONSENT_ADULT = "Declaro que tenho 18 anos ou mais."
CONSENT_TERMS = "Li e aceito os Termos de Uso e a Política de Privacidade."
CONSENT_PHOTOS = "Autorizo o Incluna a armazenar e processar as fotos que eu enviar para operar as funcionalidades da plataforma."
CONSENT_PHOTO_OWNERSHIP = "Declaro que as fotos enviadas são minhas e mostram apenas a mim."


def unfilled_placeholders():
    """Returns the [PLACEHOLDERS] that still need to be filled in the texts."""
    found = re.findall(r"\[[A-ZÀ-Ú][^\]]*\]", TERMS_TEXT + PRIVACY_TEXT)
    return sorted(set(found))
