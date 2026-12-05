import { PRIVACY_VERSION } from "@/lib/auth/constants";
import { LegalDocument } from "../legal-document";

export default function PrivacyPage() {
  return (
    <LegalDocument title="Privacy Policy" eyebrow="TRANSPARENCY AND PERSONAL DATA" version={PRIVACY_VERSION}>
      <section>
        <h2>1. Who is responsible for the data</h2>
        <p>The data controller for the Incluna prototype is Gustavo Henrique Silva de Souza, an individual managing the project at this stage. The contact channel for questions, requests, and the exercise of rights relating to personal data is <a href="mailto:incluna@protonmail.com">incluna@protonmail.com</a>.</p>
      </section>
      <section>
        <h2>2. Quais dados podem ser tratados</h2>
        <ul>
          <li><strong>Conta:</strong> email address, identifiers, and information required for authentication. Passwords are managed by the authentication service; Incluna does not store them in plain text.</li>
          <li><strong>Perfil e localização:</strong> name, age, city, connection goal, relationship status, and optional personality, appearance, and lifestyle information that you provide. When you choose a location or authorize GPS, Incluna processes approximate coordinates to associate your profile with a region and calculate distances; you do not need to provide your home address.</li>
          <li><strong>Dados que podem ser sensíveis:</strong> information about religion, gender, or romantic/sexual interests, depending on the fields offered and completed. Processing this data requires enhanced protection and a valid legal basis under the LGPD.</li>
          <li><strong>Fotos:</strong> images you submit. Current processing re-encodes images and removes embedded metadata, such as EXIF data, when present.</li>
          <li><strong>Segurança e uso:</strong> consents, preferences, likes, blocks, reports, and technical records necessary to protect the account and service, depending on the features actually enabled.</li>
          <li><strong>Maioridade:</strong> a declaration that you are at least 18 years old. The prototype currently does not perform document or biometric age verification.</li>
        </ul>
      </section>
      <section>
        <h2>3. Para que utilizamos os dados</h2>
        <p>Data may be used to create and maintain your account, allow profile setup, operate requested features, apply privacy preferences, calculate approximate distances between profiles, protect the service, investigate abuse, comply with legal obligations, or respond to valid requests from authorities.</p>
        <p>Sensitive personal data will only be processed under the circumstances authorized by Article 11 of the LGPD. When consent is used, it must be specific, informed, and revocable. Your decision regarding one field does not imply consent to the others.</p>
      </section>
      <section>
        <h2>4. Consentimentos e fotos</h2>
        <p>Optional fields that may reveal sensitive data should not be required to create an account. When the product requests separate consent for a field, lack of consent should prevent the corresponding storage or use, according to the implemented flow.</p>
        <p>Consent to store and process photos is separate from the decision to publish each image. Photos are private by default. Revoking authorization makes photos private and blocks new uploads, but does not automatically delete existing files. Files must be deleted through the photo or account removal process.</p>
      </section>
      <section>
        <h2>5. Visibilidade e compartilhamento</h2>
        <ul>
          <li><strong>Outros usuários:</strong> only fields explicitly configured as public and made available by the relevant feature may be displayed. Private fields must not be exposed in discovery.</li>
          <li><strong>Fotos:</strong> visibility to other people depends on a separate publication decision. Authorization to store a photo does not, by itself, make it public.</li>
          <li><strong>Prestadores de serviço:</strong> the project uses Supabase for authentication, database, and storage. To search for or identify locations, the server queries the public Nominatim service, which uses OpenStreetMap data. For manual searches, the location text you enter is sent to Nominatim. When you use GPS, browser coordinates are rounded to two decimal places before reverse lookup. Nominatim receives this data directly from the Incluna server and may process it under its own rules and policies; see the <a href="https://operations.osmfoundation.org/policies/nominatim/" target="_blank" rel="noreferrer">Nominatim usage policy</a> and the information provided by the <a href="https://osmfoundation.org/wiki/Privacy_Policy" target="_blank" rel="noreferrer">OpenStreetMap Foundation</a>.</li>
          <li><strong>Denúncias:</strong> when the feature is enabled, the content should only be accessible to personnel authorized for safety and moderation.</li>
          <li><strong>Autoridades:</strong> data may be shared when required by law, court order, or a valid request from a competent authority.</li>
        </ul>
        <p>Approximate coordinates associated with your profile are stored in a private database area and used on the server to calculate distances. They are not displayed to other users as latitude/longitude; the interface only shows approximate distance ranges. The city and region are not included in the public discovery data. Manual search sends the location text you enter to Nominatim; GPS lookup sends coordinates rounded to two decimal places. The external service may receive and log technical connection data under its own policies. Service providers may process data on servers outside Brazil. Processing by providers located outside Brazil must comply with the LGPD and ANPD regulations on international data transfers.</p>
      </section>
      <section>
        <h2>6. Retention and deletion</h2>
        <p>Data should only be retained for as long as necessary for the stated purposes, compliance with legal obligations, service security, or the exercise of legal rights.</p>
        <p>The current self-service deletion process is designed to remove the authentication identity, profile, photos, and like and block relationships covered by the operation. Account deletion does not mean that every record will be erased in all circumstances.</p>
        <p><strong>Mensagens:</strong> enquanto uma conversa estiver ativa, suas mensagens são mantidas para permitir o funcionamento do chat. Quando a conversa é encerrada — inclusive em decorrência da exclusão de uma conta —, as mensagens ficam sujeitas à eliminação automática após 6 meses contados da data de encerramento. Conversas ativas não são eliminadas por esse prazo, mesmo que contenham mensagens antigas.</p>
        <p><strong>Mensagens denunciadas:</strong> a message associated with a report is preserved while the review is ongoing. After the retention hold is formally released, the message may be deleted after an additional 6 months. If another report or active retention hold applies to the same message, it will remain preserved until all applicable holds are released and their respective periods have ended. The report may remain stored after the message is deleted, without necessarily retaining the reported content.</p>
        <p><strong>Outros registros:</strong> profile reports, security records, consents, and information necessary for the exercise of legal rights may be retained for as long as necessary for their respective purposes or for the period required by law. Account deletion does not automatically erase records that must be retained for these reasons.</p>
        <p>The automatic message-retention routine runs daily in batches. Deleting message content does not necessarily mean that conversation or report metadata is deleted. Backups and records kept by service providers follow their own technical cycles and retention periods, which may differ from the period applied to messages in the primary database.</p>
        <p>Retention periods for backups, technical logs, and data held by service providers still need to be confirmed against the actual service settings. No backup deletion period is stated unless it has been technically verified.</p>
      </section>
      <section>
        <h2>7. Seus direitos</h2>
        <p>Under the LGPD, you may request confirmation of processing, access, correction, anonymization, blocking or deletion where provided by law, portability, information about data sharing, information about the consequences of withholding consent, and withdrawal of consent where applicable.</p>
        <p>Send your request to <a href="mailto:incluna@protonmail.com">incluna@protonmail.com</a>. You may also file a petition with the Brazilian National Data Protection Authority (ANPD).</p>
      </section>
      <section>
        <h2>8. Information security</h2>
        <p>The project uses measures such as authentication, database access controls, private photo storage, visibility controls, and image processing to remove metadata. No system is completely free of risk.</p>
        <p>If an incident occurs that may cause significant risk or harm, notification measures for data subjects and the ANPD will be assessed and taken in accordance with applicable laws and regulations.</p>
      </section>
      <section>
        <h2>9. Menores de idade</h2>
        <p>Incluna is intended exclusively for people aged 18 or older. Registration asks users to declare that they are adults, but there is currently no document or biometric verification. If we identify an account belonging to a minor, we may restrict access and take appropriate measures, subject to legal obligations.</p>
      </section>
      <section>
        <h2>10. Updates</h2>
        <p>This Policy may be updated to reflect changes to the product, service providers, processing practices, or legislation. Significant changes will be communicated through the platform or by email. </p>
      </section>
    </LegalDocument>
  );
}
