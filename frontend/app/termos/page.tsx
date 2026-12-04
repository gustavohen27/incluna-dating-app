import { TERMS_VERSION } from "@/lib/auth/constants";\nimport { LegalDocument } from "../legal-document";

export default function TermsPage() {
  return (
    <LegalDocument title="Termos de Uso" eyebrow="REGRAS DE UTILIZAÇÃO" version={TERMS_VERSION}>
      <section>
        <h2>1. Sobre o Incluna e aceitação</h2>
        <p>O Incluna é um projeto de plataforma online destinado a pessoas com 18 anos ou mais que desejam conhecer outras pessoas para amizade, relacionamentos amorosos ou outras conexões compatíveis. O produto está em desenvolvimento e seu acesso pode ser limitado a testes e convites.</p>
        <p>Nesta fase, o projeto é administrado por Gustavo Henrique Silva de Souza, pessoa física. Para contato, dúvidas ou solicitações, utilize <a href="mailto:incluna@protonmail.com">incluna@protonmail.com</a>. Estes dados deverão ser revisados antes de qualquer oferta comercial ou lançamento público.</p>
        <p>Ao criar uma conta durante os testes, você declara que leu e aceita estes Termos e a Política de Privacidade. Estes documentos ainda são preliminares e não devem ser considerados a versão final para lançamento público.</p>
      </section>
      <section>
        <h2>2. Quem pode utilizar</h2>
        <ul>
          <li>O Incluna é destinado exclusivamente a pessoas com 18 anos ou mais.</li>
          <li>O cadastro solicita uma declaração de maioridade, mas essa declaração não equivale a verificação documental ou biométrica.</li>
          <li>Não utilize o serviço se tiver menos de 18 anos. Se houver indícios de uso por menor de idade, o acesso poderá ser restringido e a conta poderá ser encerrada, observadas as obrigações legais.</li>
        </ul>
      </section>
      <section>
        <h2>3. Conta e informações do perfil</h2>
        <ul>
          <li>Forneça informações verdadeiras, atualizadas e referentes a você.</li>
          <li>Não crie perfis falsos, não se passe por outra pessoa e não utilize fotos ou informações sem autorização.</li>
          <li>Proteja suas credenciais e informe o canal de contato se suspeitar de uso não autorizado.</li>
          <li>Os campos de perfil e as fotos devem permanecer privados por padrão. A visibilidade depende dos controles efetivamente disponibilizados no produto.</li>
        </ul>
      </section>
      <section>
        <h2>4. Conduta proibida</h2>
        <p>É proibido utilizar o Incluna para assediar, ameaçar, perseguir, discriminar, intimidar, aplicar golpes, extorquir, se passar por terceiros, compartilhar imagens íntimas sem consentimento, publicar conteúdo ilegal, coletar dados por meios automatizados, acessar contas alheias ou contornar controles de segurança.</p>
      </section>
      <section>
        <h2>5. Conteúdo enviado por você</h2>
        <p>Você mantém os direitos sobre as fotos e informações que enviar e declara possuir os direitos ou autorizações necessários. Não envie imagens de terceiros sem autorização.</p>
        <p>O armazenamento e processamento de fotos dependem de autorização específica. Essa autorização é separada da decisão de tornar cada foto pública. Revogar a autorização torna as fotos privadas e bloqueia novos envios, mas não apaga automaticamente os arquivos já armazenados. A exclusão desses arquivos deve ocorrer pelo procedimento de exclusão de fotos ou de conta disponibilizado pelo serviço.</p>
      </section>
      <section>
        <h2>6. Funcionalidades e disponibilidade</h2>
        <p>O Incluna ainda está em desenvolvimento. Telas, recursos, critérios de descoberta e funcionalidades podem ser alterados, limitados ou removidos durante os testes. A presença de uma descrição neste documento não significa que o recurso já esteja disponível.</p>
        <p>Não garantimos que você encontrará amizades, matches ou relacionamentos, nem que as informações fornecidas por outras pessoas sejam verdadeiras.</p>
      </section>
      <section>
        <h2>7. Segurança, denúncias e bloqueios</h2>
        <p>Quando os recursos correspondentes estiverem disponíveis, você poderá bloquear ou denunciar perfis e comportamentos. Denúncias poderão ser analisadas por pessoas autorizadas para segurança e moderação. Medidas como restrição, remoção de conteúdo ou encerramento de conta poderão ser adotadas para proteger usuários e aplicar estes Termos.</p>
        <p>Até a conclusão da revisão jurídica e operacional, não há prazo específico de retenção de denúncias aprovado e não existe autorização para exclusão automática desses registros. As denúncias são mantidas com acesso restrito para fins de segurança e análise de abuso. O prazo, os critérios de eliminação e as hipóteses de preservação serão definidos após avaliação das finalidades e obrigações aplicáveis.</p>
      </section>
      <section>
        <h2>8. Gratuidade e alterações comerciais</h2>
        <p>Durante o protótipo, não há oferta comercial pública. Caso sejam introduzidos recursos pagos, as condições deverão ser informadas previamente e nenhuma cobrança deverá ocorrer sem concordância expressa do usuário.</p>
      </section>
      <section>
        <h2>9. Cuidados em encontros</h2>
        <p>O Incluna não verifica antecedentes nem garante a identidade ou a conduta de outros usuários. Tenha cautela ao conversar e marcar encontros presenciais. Prefira locais públicos, avise alguém de confiança e não envie dinheiro, documentos ou dados bancários a pessoas que conheceu pela plataforma. Em situação de risco imediato, procure os serviços de emergência e as autoridades competentes.</p>
      </section>
      <section>
        <h2>10. Exclusão de conta</h2>
        <p>Você poderá solicitar a exclusão da conta pelos recursos disponibilizados no aplicativo. O fluxo técnico atual foi desenvolvido para remover a identidade de autenticação, o perfil, as fotos e as relações de curtida e bloqueio abrangidas pelo procedimento. Denúncias e outros registros poderão ser preservados quando necessário para segurança, exercício regular de direitos ou cumprimento de obrigação legal, conforme a Política de Privacidade.</p>
      </section>
      <section>
        <h2>11. Alterações e legislação</h2>
        <p>Estes Termos poderão ser atualizados para refletir mudanças no produto, nas práticas ou na legislação. Mudanças relevantes deverão ser comunicadas pela plataforma ou por e-mail. Aplicam-se as leis brasileiras, preservados os direitos que não possam ser afastados pela legislação aplicável, inclusive os direitos previstos no Código de Defesa do Consumidor.</p>
      </section>
      <section>
        <h2>12. Contato</h2>
        <p>Para dúvidas ou solicitações relacionadas ao serviço, entre em contato pelo e-mail <a href="mailto:incluna@protonmail.com">incluna@protonmail.com</a>.</p>
      </section>
    </LegalDocument>
  );
}
