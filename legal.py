import re

# Change this value every time the Terms or the Privacy Policy change
TERMS_VERSION = "2026-11-draft-4"

TERMS_TEXT = """
### 1. Quem somos e aceitação

O Incluna é um serviço online gratuito que ajuda pessoas a se conectarem e a encontrarem parceiros(as) por meio de buscas personalizáveis. Ele é operado por Gustavo Henrique Silva de Souza, pessoa física, residente em Indaiatuba/SP, contato: incluna@protonmail.com. Ao criar uma conta, você declara que leu e aceita estes Termos e a Política de Privacidade.

### 2. Quem pode usar

- O Incluna é **exclusivo para maiores de 18 anos**.
- Podemos exigir verificação de idade por meio de [MECANISMO A DEFINIR], conforme a legislação brasileira, e podemos suspender contas até a verificação ser concluída.
- Se descobrirmos que uma conta pertence a menor de 18 anos, ela será excluída.

### 3. Sua conta

- Cada pessoa pode ter uma única conta e um único perfil.
- As informações do perfil devem ser verdadeiras. Contas falsas ou que se passem por outra pessoa serão removidas.
- Você é responsável por manter sua senha em segurança e por tudo que ocorrer na sua conta.

### 4. Regras de conduta

É proibido:

- assediar, ameaçar, discriminar ou ofender outras pessoas;
- pedir dinheiro, aplicar golpes ou promover produtos e serviços;
- enviar fotos de outras pessoas, de menores de idade, com nudez ou conteúdo sexual explícito, ou que violem direitos de terceiros;
- usar o serviço para fins ilegais, coletar dados de outros usuários automaticamente ou tentar burlar a segurança;
- criar perfis falsos ou usar o app para enganar outras pessoas.

### 5. Fotos e conteúdo que você envia

Você declara que as fotos e informações enviadas são suas ou que você tem autorização para usá-las. Você nos autoriza, de forma gratuita e limitada, a exibi-las a outros usuários dentro do Incluna enquanto sua conta existir. Você continua dono do seu conteúdo. Ao excluir seu perfil, suas fotos são apagadas.

### 6. Curtidas, matches e mensagens

Um match acontece quando duas pessoas se curtem. Recursos de mensagens, quando existirem, seguirão estas mesmas regras. Podemos limitar o uso de recursos para prevenir abusos e robôs.

### 7. Denúncias, moderação e suspensão

Você pode denunciar perfis ou condutas que violem estes Termos pelo botão de denúncia no app ou pelo e-mail incluna@protonmail.com. As denúncias são tratadas de forma privada e seu acesso é limitado às pessoas autorizadas a realizar a análise de segurança e moderação. Podemos remover conteúdo, suspender ou excluir contas que violem os Termos ou a lei.

As denúncias são, em regra, conservadas por até 180 dias contados do envio. Quando uma denúncia estiver relacionada a uma investigação de segurança ainda em andamento, sua conservação poderá continuar enquanto a investigação for necessária. Encerrada a investigação, a denúncia volta a seguir o procedimento normal de descarte, sem prejuízo de prazo maior exigido por lei ou ordem de autoridade competente.

### 8. Gratuidade e mudanças

O Incluna é gratuito. Caso recursos pagos sejam criados no futuro, avisaremos antes de qualquer cobrança, e ninguém será cobrado sem concordar de forma expressa.

### 9. Segurança nos encontros

O Incluna não verifica a vida pessoal nem os antecedentes dos usuários. Ao conhecer alguém pessoalmente: marque o primeiro encontro em local público, avise alguém de confiança, não envie dinheiro nem dados bancários, e desconfie de pedidos de urgência. Em caso de risco, procure a polícia.

### 10. Responsabilidade

O serviço é oferecido no estado em que se encontra e pode ter falhas ou interrupções. Nos limites da lei, o Incluna não se responsabiliza por condutas de usuários, por encontros presenciais nem por informações falsas fornecidas por terceiros. Isso não afasta direitos que a lei garante a você, inclusive os do Código de Defesa do Consumidor.

### 11. Encerramento

Você pode solicitar a exclusão do seu perfil. O perfil e as fotos associadas serão excluídos conforme o procedimento técnico do serviço. A exclusão do perfil não apaga automaticamente denúncias que precisem ser preservadas para segurança: elas poderão ser mantidas por até 180 dias desde o envio ou, excepcionalmente, enquanto uma investigação de segurança relacionada estiver em andamento. Quando um perfil relacionado à denúncia for excluído, os vínculos com esse perfil serão removidos; o conteúdo da denúncia poderá permanecer durante o período de retenção aplicável. Outras hipóteses de conservação obrigatória por lei também poderão ser aplicadas. Consulte a Política de Privacidade para mais detalhes.

Podemos encerrar o serviço, avisando os usuários com antecedência razoável.

### 12. Alterações, lei e foro

Podemos atualizar estes Termos e avisaremos por e-mail ou no app quando a mudança for relevante. Valem as leis do Brasil. Fica eleito o foro do domicílio do usuário, conforme a legislação do consumidor.
"""

PRIVACY_TEXT = """
### 1. Quem é responsável pelos seus dados

O controlador dos dados é Gustavo Henrique Silva de Souza, contato: incluna@protonmail.com. Esse mesmo e-mail atende pedidos sobre dados pessoais.

### 2. Que dados coletamos

- **Conta:** e-mail e senha (a senha é guardada de forma protegida pelo serviço de autenticação, sem que a vejamos).
- **Perfil:** nome, idade, cidade, o que você procura, estado civil, características de personalidade, aparência e estilo de vida que você escolher preencher.
- **Dados sensíveis:** religião (opcional) e o gênero pelo qual você se interessa, que pode indicar orientação sexual. Tratamos esses dados apenas com o seu consentimento específico.
- **Fotos** que você enviar. Removemos metadados das fotos, como a localização GPS.
- **Uso:** curtidas, matches, filtros de busca e registros técnicos necessários ao funcionamento e à segurança.
- **Verificação de idade:** [DESCREVER QUANDO O MECANISMO FOR ESCOLHIDO].

### 3. Para que usamos e em que base legal

- Criar e manter sua conta e exibir seu perfil nas buscas: execução do serviço que você solicita.
- Tratar dados sensíveis (religião, orientação): seu consentimento específico e destacado (LGPD, art. 11), que você pode revogar a qualquer momento.
- Verificar a idade: cumprimento de obrigação legal.
- Segurança, prevenção de fraudes e abusos: legítimo interesse.

Não vendemos seus dados e não os usamos para publicidade de terceiros.

### 4. Quem vê seus dados

- **Outros usuários logados** veem seu perfil e suas fotos conforme as buscas. Antes de preencher, considere que esses dados ficam visíveis a eles.
- **Prestadores de serviço**, que tratam dados em nosso nome: Supabase (banco de dados, autenticação e armazenamento de fotos), Streamlit Community Cloud (hospedagem do app) e [PRESTADOR DE VERIFICAÇÃO DE IDADE, SE HOUVER]. Os servidores podem estar fora do Brasil, e adotamos prestadores que oferecem salvaguardas adequadas.
- **Denúncias:** o conteúdo é acessível ao denunciante enquanto estiver vinculado à sua conta e às pessoas autorizadas a realizar a moderação e a segurança. Uma denúncia pode continuar armazenada após a exclusão de um dos perfis envolvidos, com os vínculos correspondentes removidos.
- **Autoridades**, quando houver obrigação legal ou ordem judicial.

### 5. Por quanto tempo guardamos

Guardamos os dados do perfil enquanto sua conta existir e pelo tempo técnico necessário para concluir a exclusão. Ao excluir o perfil, apagamos o perfil, as fotos e as relações de curtida associadas, conforme o funcionamento do banco de dados e do armazenamento.

**Denúncias:** conservamos cada denúncia por até 180 dias contados do envio. Se ela estiver relacionada a uma investigação de segurança ainda em andamento, a conservação poderá ser estendida enquanto a investigação permanecer necessária. Quando a investigação terminar, a exceção será encerrada e a denúncia poderá ser eliminada pelo procedimento de descarte. A exclusão de uma conta não apaga automaticamente uma denúncia relacionada: os vínculos com o perfil excluído são removidos, mas o conteúdo da denúncia pode ser mantido pelo prazo aplicável. O acesso às denúncias é restrito ao denunciante enquanto houver vínculo com sua conta e às pessoas autorizadas para moderação e segurança.

Cópias de segurança podem permanecer por até 30 dias antes de serem eliminadas. Dados que a lei exigir que mantenhamos serão guardados pelo prazo legal.

### 6. Seus direitos

Você pode pedir, a qualquer momento: confirmação de que tratamos seus dados; acesso; correção; anonimização, bloqueio ou eliminação de dados desnecessários ou tratados em desacordo com a lei; portabilidade; informação sobre com quem compartilhamos; e revogação do consentimento. Escreva para incluna@protonmail.com e responderemos em até 15 dias. Você também pode reclamar à ANPD (Autoridade Nacional de Proteção de Dados).

### 7. Segurança

Usamos autenticação de usuários, regras de acesso para que cada pessoa altere só os próprios dados, armazenamento privado para fotos e remoção de metadados das imagens. Nenhum sistema é 100% seguro. Se ocorrer um incidente que possa causar risco relevante, avisaremos os usuários afetados e a ANPD, conforme a lei.

### 8. Menores de idade

O Incluna não é destinado a menores de 18 anos e não coleta dados de menores de forma intencional. Contas de menores serão excluídas.

### 9. Cookies e dados técnicos

O app usa apenas o necessário para manter você logado. [SE ADICIONAR FERRAMENTA DE ANÁLISE DE USO, DESCREVER AQUI.]

### 10. Mudanças

Avisaremos sobre mudanças relevantes nesta Política. Vigência: [DATA DE PUBLICAÇÃO].
"""

# Texts for the sign-up checkboxes
CONSENT_ADULT = "Declaro que tenho 18 anos ou mais."
CONSENT_TERMS = "Li e aceito os Termos de Uso e a Política de Privacidade."
CONSENT_SENSITIVE = (
    "Consinto, de forma específica e destacada, com o tratamento dos meus "
    "dados sensíveis (como religião e o gênero pelo qual me interesso, que pode "
    "indicar orientação sexual) para que meu perfil apareça a outros usuários e "
    "a busca funcione. Posso revogar este consentimento a qualquer momento, "
    "excluindo meu perfil ou pedindo por e-mail."
)
CONSENT_PHOTOS = "Declaro que as fotos enviadas são minhas e mostram apenas a mim."


def unfilled_placeholders():
    """Returns the [PLACEHOLDERS] that still need to be filled in the texts."""
    found = re.findall(r"\[[A-ZÀ-Ú][^\]]*\]", TERMS_TEXT + PRIVACY_TEXT)
    return sorted(set(found))