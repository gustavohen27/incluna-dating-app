import { PRIVACY_VERSION } from "@/lib/auth/constants";
import { LegalDocument } from "../legal-document";

export default function PrivacyPage() {
  return (
    <LegalDocument title="Política de Privacidade" eyebrow="TRANSPARÊNCIA E DADOS PESSOAIS" version={PRIVACY_VERSION}>
      <section>
        <h2>1. Quem é responsável pelos dados</h2>
        <p>O controlador do protótipo Incluna é Gustavo Henrique Silva de Souza, pessoa física que administra o projeto nesta fase. O canal para dúvidas, solicitações e exercício de direitos relacionados a dados pessoais é <a href="mailto:incluna@protonmail.com">incluna@protonmail.com</a>.</p>
      </section>
      <section>
        <h2>2. Quais dados podem ser tratados</h2>
        <ul>
          <li><strong>Conta:</strong> endereço de e-mail, identificadores e informações necessárias à autenticação. A senha é gerenciada pelo serviço de autenticação; o Incluna não deve armazená-la em texto simples.</li>
          <li><strong>Perfil e localização:</strong> nome, idade, cidade, objetivo de conexão, situação de relacionamento e informações opcionais de personalidade, aparência e estilo de vida que você preencher. Quando você escolhe uma localidade ou autoriza o GPS, o Incluna trata coordenadas aproximadas para associar o perfil a uma região e calcular distâncias; não é necessário informar endereço residencial.</li>
          <li><strong>Dados que podem ser sensíveis:</strong> informações sobre religião, gênero ou interesses afetivos/sexuais, conforme os campos oferecidos e preenchidos. O tratamento desses dados exige proteção reforçada e uma hipótese legal válida nos termos da LGPD.</li>
          <li><strong>Fotos:</strong> imagens enviadas por você. O processamento atual reencoda as imagens e remove metadados incorporados, como dados EXIF, quando presentes.</li>
          <li><strong>Segurança e uso:</strong> consentimentos, preferências, curtidas, bloqueios, denúncias e registros técnicos necessários à proteção da conta e do serviço, conforme os recursos efetivamente habilitados.</li>
          <li><strong>Maioridade:</strong> declaração de que você tem 18 anos ou mais. Atualmente, o protótipo não realiza verificação documental ou biométrica de idade.</li>
        </ul>
      </section>
      <section>
        <h2>3. Para que utilizamos os dados</h2>
        <p>Os dados podem ser utilizados para criar e manter a conta, permitir a configuração do perfil, operar recursos solicitados, aplicar preferências de privacidade, calcular distâncias aproximadas entre perfis, proteger o serviço, investigar abuso e cumprir obrigações legais ou responder a solicitações válidas de autoridades.</p>
        <p>Dados pessoais sensíveis somente serão tratados nas hipóteses autorizadas pelo art. 11 da LGPD. Quando o consentimento for utilizado, ele deverá ser específico, informado e revogável. A decisão sobre um campo não implica consentimento para os demais.</p>
      </section>
      <section>
        <h2>4. Consentimentos e fotos</h2>
        <p>Campos opcionais que possam revelar dados sensíveis não devem ser exigidos para criar uma conta. Quando o produto solicitar consentimento separado para um campo, a ausência de consentimento deve impedir o armazenamento ou uso correspondente, conforme o fluxo implementado.</p>
        <p>O consentimento para armazenar e processar fotos é separado da decisão de publicar cada imagem. As fotos começam privadas. Revogar a autorização torna as fotos privadas e bloqueia novos envios, mas não apaga automaticamente os arquivos existentes. A exclusão dos arquivos deve seguir o procedimento de remoção de fotos ou de conta.</p>
      </section>
      <section>
        <h2>5. Visibilidade e compartilhamento</h2>
        <ul>
          <li><strong>Outros usuários:</strong> somente campos expressamente configurados como públicos e disponibilizados pelo recurso correspondente podem ser exibidos. Campos privados não devem ser expostos na descoberta.</li>
          <li><strong>Fotos:</strong> a visualização por outras pessoas depende de uma decisão de publicação separada. A autorização de armazenamento, por si só, não torna uma foto pública.</li>
          <li><strong>Prestadores de serviço:</strong> o projeto utiliza Supabase para autenticação, banco de dados e armazenamento. Para pesquisar ou identificar localidades, o servidor consulta o serviço público Nominatim, que utiliza dados do OpenStreetMap. Na busca manual, o texto da localidade informado é enviado ao Nominatim. Quando você usa o GPS, as coordenadas do navegador são arredondadas para duas casas decimais antes da consulta reversa. O Nominatim recebe esses dados diretamente do servidor do Incluna e pode tratá-los conforme suas próprias regras e políticas; consulte a <a href="https://operations.osmfoundation.org/policies/nominatim/" target="_blank" rel="noreferrer">política de uso do Nominatim</a> e as informações da <a href="https://osmfoundation.org/wiki/Privacy_Policy" target="_blank" rel="noreferrer">OpenStreetMap Foundation</a>.</li>
          <li><strong>Denúncias:</strong> quando o recurso estiver habilitado, o conteúdo deverá ser acessível apenas a pessoas autorizadas para segurança e moderação.</li>
          <li><strong>Autoridades:</strong> dados poderão ser compartilhados quando exigido por lei, ordem judicial ou solicitação válida de autoridade competente.</li>
        </ul>
        <p>As coordenadas aproximadas associadas ao perfil são armazenadas em área privada do banco de dados e utilizadas no servidor para calcular distâncias. Elas não são exibidas como latitude/longitude para outros usuários; a interface apresenta apenas faixas de distância aproximadas. A cidade e a região não integram a projeção pública da descoberta. A busca manual envia ao Nominatim o texto da localidade digitado; a consulta por GPS envia coordenadas arredondadas a duas casas decimais. O serviço externo pode receber e registrar dados técnicos da conexão conforme suas próprias políticas. Prestadores podem processar dados em servidores fora do Brasil. O tratamento por prestadores localizados fora do Brasil deverá observar a LGPD e a regulamentação da ANPD sobre transferência internacional de dados.</p>
      </section>
      <section>
        <h2>6. Retenção e exclusão</h2>
        <p>Os dados devem ser mantidos somente pelo tempo necessário às finalidades informadas, ao cumprimento de obrigações legais, à segurança do serviço ou ao exercício regular de direitos.</p>
        <p>O fluxo atual de autoexclusão foi desenvolvido para remover a identidade de autenticação, o perfil, as fotos e as relações de curtida e bloqueio abrangidas pela operação. A exclusão de conta não significa que todo registro será apagado em qualquer circunstância.</p>
        <p><strong>Mensagens:</strong> enquanto uma conversa estiver ativa, suas mensagens são mantidas para permitir o funcionamento do chat. Quando a conversa é encerrada — inclusive em decorrência da exclusão de uma conta —, as mensagens ficam sujeitas à eliminação automática após 6 meses contados da data de encerramento. Conversas ativas não são eliminadas por esse prazo, mesmo que contenham mensagens antigas.</p>
        <p><strong>Mensagens denunciadas:</strong> uma mensagem associada a uma denúncia fica preservada enquanto a análise estiver em andamento. Após a liberação formal da retenção, a mensagem poderá ser eliminada depois de mais 6 meses. Se houver outra denúncia ou retenção ativa relacionada à mesma mensagem, ela continuará preservada até que todas as retenções aplicáveis sejam liberadas e seus respectivos prazos terminem. A denúncia poderá continuar armazenada mesmo depois da eliminação da mensagem, sem necessariamente manter o conteúdo denunciado.</p>
        <p><strong>Outros registros:</strong> denúncias de perfis, registros de segurança, consentimentos e informações necessárias ao exercício regular de direitos poderão ser mantidos pelo tempo necessário às finalidades correspondentes ou pelo prazo exigido por lei. A exclusão da conta não implica eliminação automática de registros que precisem ser preservados por esses motivos.</p>
        <p>A rotina automática de mensagens é executada diariamente em lotes. A eliminação do conteúdo da mensagem não significa necessariamente a eliminação dos metadados da conversa ou da denúncia. Backups e registros mantidos por prestadores seguem os ciclos e prazos técnicos desses serviços, que podem ser diferentes do prazo aplicado às mensagens no banco principal.</p>
        <p>Os prazos de retenção de backups, logs técnicos e dados mantidos pelos prestadores ainda precisam ser confirmados com as configurações efetivas dos serviços. Não é informado um prazo de eliminação de backups que ainda não tenha sido tecnicamente validado.</p>
      </section>
      <section>
        <h2>7. Seus direitos</h2>
        <p>Nos termos da LGPD, você pode solicitar confirmação do tratamento, acesso, correção, anonimização, bloqueio ou eliminação nos casos previstos em lei, portabilidade, informações sobre compartilhamentos, informação sobre consequências de não consentir e revogação do consentimento, quando aplicável.</p>
        <p>Envie sua solicitação para <a href="mailto:incluna@protonmail.com">incluna@protonmail.com</a>. Você também pode apresentar petição à Autoridade Nacional de Proteção de Dados (ANPD).</p>
      </section>
      <section>
        <h2>8. Segurança da informação</h2>
        <p>O projeto utiliza medidas como autenticação, controles de acesso no banco de dados, armazenamento privado de fotos, controles de visibilidade e processamento de imagens para remoção de metadados. Nenhum sistema é totalmente livre de riscos.</p>
        <p>Se ocorrer incidente que possa acarretar risco ou dano relevante, serão avaliadas e adotadas as medidas de comunicação aos titulares e à ANPD conforme a legislação e regulamentação aplicáveis.</p>
      </section>
      <section>
        <h2>9. Menores de idade</h2>
        <p>O Incluna é destinado exclusivamente a pessoas com 18 anos ou mais. O cadastro solicita uma declaração de maioridade, mas não há atualmente verificação documental ou biométrica. Se identificarmos uma conta de menor, poderemos restringir o acesso e adotar medidas apropriadas, observadas as obrigações legais.</p>
      </section>
      <section>
        <h2>10. Atualizações</h2>
        <p>Esta Política poderá ser atualizada para refletir mudanças no produto, nos prestadores, nas práticas de tratamento ou na legislação. Mudanças relevantes deverão ser comunicadas pela plataforma ou por e-mail. </p>
      </section>
    </LegalDocument>
  );
}
