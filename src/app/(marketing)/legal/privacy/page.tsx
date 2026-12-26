import type { Metadata } from "next";
import Link from "next/link";

import { LegalDocument, LegalTable, type LegalSection } from "@/components/marketing/legal-document";
import { brand } from "@/config/brand";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What personal data Traivr collects, why, who receives it, how long it is kept, and the choices you have.",
};

const mail = <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>;

// Every statement here describes what the code does. If a change alters what
// is collected, kept or shared, change this page in the same commit.
// Retention windows: src/server/services/data-retention.ts.
const SECTIONS: LegalSection[] = [
  {
    id: "who", title: "Who this covers",
    body: (
      <>
        <p>{brand.legalName} (“we”) runs {brand.domain}, where AI companies get work done by trainers and other experts. This policy covers visitors, people who apply to be trainers, trainers, and people who use an AI company&apos;s account.</p>
        <p>We decide how the data described here is used. The exception is content an AI company uploads for its own projects. We handle that for the company, on its instructions, so ask the company first about data of yours in its content.</p>
        <p>For any privacy question or request, write to {mail}.</p>
      </>
    ),
  },
  {
    id: "collect", title: "What we collect",
    body: (
      <ul>
        <li><strong>Account:</strong> your name, email address, and password, which we store only in scrambled form. If you use Google to sign in, Google gives us your name and email address.</li>
        <li><strong>Trainer application and profile:</strong> your country, area of expertise, background, and anything else you add, such as skills, languages and your CV. CVs are stored encrypted, only the people who decide applications can open them, and if we turn you down we delete yours 90 days later.</li>
        <li><strong>Assessments and work:</strong> your answers, the tasks you do, the time they take, reviews, quality scores, appeals and disputes.</li>
        <li><strong>Identity check:</strong> photos of your ID, photos from a face scan or a selfie, and your ID&apos;s number, expiry date and issuing country. The next section explains this in full.</li>
        <li><strong>Payments:</strong> what you earn and are paid, and where to pay you, such as an M-Pesa phone number.</li>
        <li><strong>Company accounts:</strong> company name, website, size, industry and contact person, plus projects, invoices and the team members added.</li>
        <li><strong>Sign-in and security:</strong> IP address, browser type and sign-in times. When you sign up, each time you sign in, and from time to time while you are signed in, we note the approximate place your connection comes from (country, region and city), the network it uses and your device&apos;s time zone. We compare these with where you signed up, the country on your profile and the country of your ID, and we look for signs that a VPN or proxy is in use. Staff see the result. It never blocks you by itself. We never collect GPS location. We also note how an ID scan went, such as the kind of phone and how long it took, so we can fix problems. Those notes hold no photos or ID details.</li>
        <li><strong>Visit statistics:</strong> which of our pages are viewed and for how long, the site a visitor came from, any campaign tag on the link, country, region and city, the kind of device, browser and language, the width of the browser window, and whether the visitor was signed in. We count this ourselves, without cookies. We don&apos;t store the IP address: we turn it into a number that changes every day, so we can count a visitor once today and can&apos;t recognise them tomorrow. If your browser sends a &quot;Do Not Track&quot; or Global Privacy Control signal, we don&apos;t count your visit.</li>
        <li><strong>Messages:</strong> what you send to support or through our contact form.</li>
      </ul>
    ),
  },
  {
    id: "identity", title: "ID and face checks",
    body: (
      <>
        <p>Trainers must prove who they are before doing client work. We ask for your consent on screen first. Here is what happens:</p>
        <ul>
          <li>You scan, photograph or upload your ID, then scan your face or send a selfie.</li>
          <li>Software on our own servers reads the ID and measures how alike the face on it and your face are. During a face scan, your own device also follows your face to guide you.</li>
          <li>A person on our team makes the decision. The software never approves or rejects anyone.</li>
        </ul>
        <p><strong>What we keep, and for how long</strong></p>
        <LegalTable
          head={["Data", "How long"]}
          rows={[
            ["Face measurements used for the comparison", "Only while the comparison runs. We never save them."],
            ["Photos of your ID and face, and the details read from your ID", "Encrypted, until a person decides. They are then deleted, whether you are approved or not."],
            ["The decision, its date, the issuing country, and a score for how alike the faces were", "While your account exists."],
            ["A scrambled code made from your ID number", "While your account exists. It lets us notice one ID used on two accounts. It is not the number itself."],
          ]}
        />
        <p>Encrypted copies can remain for a short time in our database provider&apos;s automatic backups after we delete something.</p>
        <p>We don&apos;t sell, rent or trade ID photos, face photos or face measurements. We don&apos;t use them to train AI, and we don&apos;t give them to the AI companies you work for.</p>
        <p>You can change your mind while your check is waiting. Write to {mail} and we will delete the photos. Without an identity check you can&apos;t take client work. If you can&apos;t or don&apos;t want to use the face scan, you can send a selfie instead, or write to us about another way.</p>
      </>
    ),
  },
  {
    id: "use", title: "Why we use it",
    body: (
      <>
        <LegalTable
          head={["Why", "Our legal reason, where the law asks for one"]}
          rows={[
            ["To run your account, match and review work, and pay you", "Our contract with you"],
            ["To check your ID and face", "Your explicit consent"],
            ["To prevent fraud, shared accounts and abuse, and keep the service secure", "Our legitimate interest in a safe service"],
            ["To measure and improve the quality of work", "Our legitimate interest in reliable results for clients"],
            ["To count visits and see which pages and links work", "Our legitimate interest in improving the site"],
            ["To send emails about your account, work and payments", "Our contract with you"],
            ["To keep records for tax, accounting and disputes", "Legal duties, and our legitimate interest in settling disputes"],
          ]}
        />
        <p>Some scores are worked out by software, such as assessment marks for multiple-choice questions and quality scores. If you think a review of your work is wrong, you can appeal and a person will look at it.</p>
      </>
    ),
  },
  {
    id: "share", title: "Who receives it",
    body: (
      <>
        <p>We don&apos;t sell personal data, and we don&apos;t share it for advertising. It goes to:</p>
        <ul>
          <li><strong>Companies that run parts of our service,</strong> such as hosting, database, email and payments. The <Link href="/security/sub-processors">sub-processor list</Link> names each one and what it handles.</li>
          <li><strong>AI companies whose projects you work on,</strong> which receive the work and information about its quality. They don&apos;t receive your ID, face photos or payment details.</li>
          <li><strong>Authorities or courts,</strong> when the law requires it, or when needed to protect someone from harm or fraud.</li>
          <li><strong>A new owner,</strong> if the business is sold or merged. This policy would continue to apply to your data unless you are told otherwise first.</li>
        </ul>
      </>
    ),
  },
  {
    id: "countries", title: "Where it is stored",
    body: <p>Our main service providers store data in the United States. If you live elsewhere, including Kenya, the United Kingdom or the European Union, your data leaves your country and may have different legal protection there. Where your law requires a specific safeguard or your consent for this, we rely on it. Write to {mail} to ask which applies to you.</p>,
  },
  {
    id: "keep", title: "How long we keep it",
    body: (
      <>
        <LegalTable
          head={["Data", "How long"]}
          rows={[
            ["ID and face photos", "Until a person decides on your check"],
            ["Sign-in history and approximate location", "90 days. The country, region and city you signed up from stay while your account exists"],
            ["Visit statistics", "14 months"],
            ["Account, profile, assessments and work history", "While your account exists, and after that only as needed for the records below"],
            ["Log of important actions, such as approvals and payments", "7 years"],
            ["Payment, invoice and tax records", "As long as tax and accounting law requires"],
          ]}
        />
        <p>Work that has been delivered to an AI company stays with that company.</p>
      </>
    ),
  },
  {
    id: "rights", title: "Your choices and rights",
    body: (
      <>
        <p>Depending on where you live, you can ask us to:</p>
        <ul>
          <li>give you a copy of your data, in a form you can take elsewhere</li>
          <li>correct something that is wrong</li>
          <li>delete your data or close your account</li>
          <li>stop or limit a use you object to</li>
          <li>withdraw a consent you gave, which doesn&apos;t affect what happened before</li>
          <li>have a person look again at a decision made by software</li>
        </ul>
        <p>Write to {mail} from the email address on your account. We may need to confirm it&apos;s you. We answer within 30 days, or sooner where your law says so. It&apos;s free, and we won&apos;t treat you worse for asking. If the law makes us keep something, we&apos;ll tell you what and why.</p>
        <p>You can also complain to your data protection authority. In Kenya that is the Office of the Data Protection Commissioner, and in the United Kingdom the Information Commissioner&apos;s Office. In the European Union it is the authority in your country, and in the United States your state attorney general.</p>
      </>
    ),
  },
  {
    id: "security", title: "How we protect it",
    body: <p>Connections are encrypted. ID photos, ID details, payout phone numbers and the addresses in your sign-in history are also encrypted one by one in our database. Staff see only what their role allows, and important actions are logged. No system is perfectly secure. If a breach puts you at risk, we will tell you and the authorities as the law requires.</p>,
  },
  {
    id: "children", title: "Age limit",
    body: <p>{brand.name} is for adults. You must be 18 or older to have an account, and we don&apos;t knowingly collect data from anyone younger. If you think we have, write to {mail} and we will delete it.</p>,
  },
  {
    id: "changes", title: "Changes to this policy",
    body: <p>We&apos;ll change the date at the top when we update this page. If a change matters to you, such as a new use of your data, we&apos;ll email you before it takes effect. We&apos;ll ask for consent again where it&apos;s needed. See also our <Link href="/legal/cookies">cookie policy</Link>.</p>,
  },
];

export default function PrivacyPage() {
  return <LegalDocument title="Privacy policy" summary="What we collect, why, who receives it, and how to have it deleted." sections={SECTIONS} />;
}
