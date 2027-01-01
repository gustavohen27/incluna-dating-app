import { TERMS_VERSION } from "@/lib/auth/constants";
import { LegalDocument } from "../legal-document";

export default function TermsPage() {
  return (
    <LegalDocument title="Terms of Use" eyebrow="TERMS OF SERVICE" version={TERMS_VERSION}>
      <section>
        <h2>1. About Incluna and acceptance</h2>
        <p>Incluna is an online platform project intended for people aged 18 or older who want to meet others for friendship, romantic relationships, or other compatible connections. The product is under development, and access may be limited to testing and invitations.</p>
        <p>By creating an account, you confirm that you have read and accept these Terms and the Privacy Policy.</p>
      </section>
      <section>
        <h2>2. Who can use Incluna</h2>
        <ul>
          <li>Incluna is intended exclusively for people aged 18 or older.</li>
          <li>Registration asks you to declare that you are an adult, but this declaration is not equivalent to document or biometric verification.</li>
          <li>Do not use the service if you are under 18. If there are indications that a minor is using the service, access may be restricted and the account may be closed, subject to legal obligations.</li>
        </ul>
      </section>
      <section>
        <h2>3. Account and profile information</h2>
        <ul>
          <li>Provide truthful, up-to-date information about yourself.</li>
          <li>Do not create fake profiles, impersonate another person, or use photos or information without permission.</li>
          <li>Protect your credentials and contact us if you suspect unauthorized use.</li>
          <li>Profile fields and photos are private by default. Visibility depends on the controls actually made available in the product.</li>
          <li>Sexuality is optional sensitive profile information. By choosing to provide it, you authorize Incluna to process it for profile functionality. It remains private by default and is disclosed to other users only if you explicitly change its visibility to Public. You may remove or make this information private through the profile controls.</li>
        </ul>
      </section>
      <section>
        <h2>4. Prohibited conduct</h2>
        <p>You may not use Incluna to harass, threaten, stalk, discriminate against, or intimidate others; commit fraud or extortion; impersonate third parties; share intimate images without consent; publish illegal content; collect data through automated means; access other people’s accounts; or bypass security controls.</p>
      </section>
      <section>
        <h2>5. Content you submit</h2>
        <p>You retain the rights to the photos and information you submit and declare that you have the necessary rights or permissions. Do not submit images of third parties without authorization.</p>
        <p>Photo storage and processing require specific authorization. This authorization is separate from the decision to make each photo public. Revoking authorization makes photos private and blocks new uploads, but does not automatically delete files already stored. Those files must be deleted through the photo or account deletion process provided by the service.</p>
      </section>
      <section>
        <h2>6. Features and availability</h2>
        <p>Incluna is still under development. Screens, features, discovery criteria, and functionality may be changed, limited, or removed during testing. A feature being described in this document does not mean it is already available.</p>
        <p>We do not guarantee that you will find friendships, Matches, or relationships, or that information provided by other people is accurate.</p>
      </section>
      <section>
        <h2>7. Safety, reports, and blocks</h2>
        <p>When the relevant features are available, you may block or report profiles and behavior. Reports may be reviewed by authorized personnel for safety and moderation. Measures such as restrictions, content removal, or account closure may be taken to protect users and enforce these Terms.</p>
        <p>Reports are kept with restricted access for safety and abuse-review purposes. When a report is linked to a message, that message is preserved while the review is ongoing. After the retention hold is formally released, the message may be deleted after an additional 6 months. The report may remain stored even after the message is deleted, as described in the Privacy Policy.</p>
      </section>
      <section>
        <h2>8. Free access and commercial changes</h2>
        <p>During the prototype phase, there is no public commercial offering. If paid features are introduced, their terms must be disclosed in advance, and no charge will be made without the user’s express agreement.</p>
      </section>
      <section>
        <h2>9. Safety when meeting in person</h2>
        <p>Incluna does not conduct background checks or guarantee the identity or conduct of other users. Be cautious when communicating and arranging in-person meetings. Choose public places, tell someone you trust, and do not send money, documents, or banking information to people you meet through the platform. In an immediate emergency, contact emergency services and the relevant authorities.</p>
      </section>
      <section>
        <h2>10. Account deletion</h2>
        <p>You may request account deletion through the features made available in the app. The current technical process is designed to remove the authentication identity, profile, photos, and like and block relationships covered by the process. Deletion ends active conversations associated with the account, but does not immediately delete messages: they are subject to a period of up to 6 months from the conversation end date. Messages linked to reports remain preserved during review and, after the retention hold is formally released, for an additional 6 months. Reports and other records may be retained when necessary for safety, the exercise of legal rights, or compliance with legal obligations, as described in the Privacy Policy.</p>
      </section>
      <section>
        <h2>11. Changes and governing law</h2>
        <p>These Terms may be updated to reflect changes to the product, practices, or legislation. Significant changes will be communicated through the platform or by email. Brazilian law applies, without limiting rights that cannot be waived under applicable law, including rights under the Consumer Protection Code.</p>
      </section>
      <section>
        <h2>12. Contact</h2>
        <p>For questions or requests related to the service, contact us at <a href="mailto:incluna@protonmail.com">incluna@protonmail.com</a>.</p>
      </section>
    </LegalDocument>
  );
}
