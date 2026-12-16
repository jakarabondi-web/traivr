import type { Metadata } from "next";
import Link from "next/link";

import { LegalDocument, LegalTable, type LegalSection } from "@/components/marketing/legal-document";
import { brand } from "@/config/brand";

export const metadata: Metadata = {
  title: "Data processing agreement",
  description: "How Traivr handles personal data for the AI companies that use it: instructions, security, sub-processors, transfers, breaches and deletion.",
};

const mail = <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>;

// Accepted on the company set-up form and recorded with LEGAL_VERSION. Every
// security statement must stay true of the code. Change both together.
const SECTIONS: LegalSection[] = [
  {
    id: "about", title: "About this agreement",
    body: (
      <>
        <p>This data processing agreement (“DPA”) is between the company that accepts it (“you”) and {brand.legalName} (“we”). It is part of our <Link href="/legal/terms">terms of service</Link> and lasts as long as we handle personal data for you.</p>
        <p>It applies when your projects contain personal data and a data protection law covers it, such as the EU or UK GDPR, the Kenya Data Protection Act 2019 or the California Consumer Privacy Act (“Data Protection Law”). Words such as “personal data”, “controller”, “processor” and “data subject” mean what that law says.</p>
        <p>If you have signed a separate data agreement with us, that one wins. If this DPA and the terms differ on personal data, this DPA wins.</p>
      </>
    ),
  },
  {
    id: "roles", title: "Who decides what",
    body: (
      <>
        <p>For personal data in the content you send us and the answers we deliver (“Client Data”), you are the controller and we are your processor. If you act for someone else, they are the controller and we are your sub-processor.</p>
        <p>We are a separate controller for our own records, such as your team&apos;s accounts, billing and trainers&apos; identity checks. Our <Link href="/legal/privacy">privacy policy</Link> covers those.</p>
      </>
    ),
  },
  {
    id: "instructions", title: "Your instructions",
    body: (
      <>
        <p>We use Client Data only on your documented instructions. Those are the terms, this DPA, your project settings and instructions, and your use of the site and API. We will also use it if a law requires us to, and will tell you first unless that law forbids it.</p>
        <p>We won&apos;t:</p>
        <ul>
          <li>sell Client Data, or share it for advertising</li>
          <li>use it to train AI models of our own or for another client</li>
          <li>keep, use or disclose it outside our business relationship with you</li>
          <li>combine it with personal data from other sources, except where the law lets a processor do so</li>
        </ul>
        <p>If we think an instruction breaks Data Protection Law, we&apos;ll tell you and may pause that work. If we can no longer meet our duties under that law, we&apos;ll tell you, and you may stop us using the data.</p>
      </>
    ),
  },
  {
    id: "your-duties", title: "What you agree to",
    body: (
      <ul>
        <li>You have a lawful reason to share the data with us, and have given people any notice the law requires.</li>
        <li>You send only the personal data a project needs, and remove or disguise it where you can.</li>
        <li>You don&apos;t send special categories of data, such as health or biometric data, or data about children or criminal records, unless we agree in writing first.</li>
        <li>You don&apos;t send payment card numbers or government ID numbers.</li>
      </ul>
    ),
  },
  {
    id: "people", title: "People who see the data",
    body: <p>Only people who need Client Data for your work can see it: the trainers and reviewers on your projects, and staff whose role requires it. Each has agreed to keep it confidential, and that duty continues after they stop working with us.</p>,
  },
  {
    id: "security", title: "Security",
    body: (
      <>
        <p>We keep technical and organisational measures that suit the risk. They are listed in Annex B. We may change them, but won&apos;t lower the overall protection.</p>
      </>
    ),
  },
  {
    id: "sub-processors", title: "Sub-processors",
    body: (
      <>
        <p>You give us general permission to use the companies in our <Link href="/security/sub-processors">sub-processor list</Link>. Each one must protect the data to the standard of this DPA, and we are responsible to you for what they do with it. Individual trainers work under our direction and their confidentiality duty, not as sub-processors.</p>
        <p>We&apos;ll email your company&apos;s admins at least 30 days before adding or replacing a sub-processor that handles Client Data. You can object within that time for a good data protection reason. If we can&apos;t find a fix together, you may end the affected projects and pay only for work already accepted.</p>
      </>
    ),
  },
  {
    id: "transfers", title: "Sending data to other countries",
    body: (
      <>
        <p>We store Client Data in the United States, and trainers may see it from the countries where they work. You can ask us to limit a project to certain countries.</p>
        <p>Where the law requires a safeguard for a transfer from you to us, these apply as part of this DPA:</p>
        <ul>
          <li><strong>European Economic Area:</strong> the Standard Contractual Clauses in Commission Implementing Decision (EU) 2021/914. Module Two applies if you are a controller, and Module Three if you are a processor. Clause 7 applies. In Clause 9, Option 2 applies with 30 days&apos; notice. The optional wording in Clause 11 doesn&apos;t apply. In Clauses 17 and 18, the law and courts of Ireland apply. Annexes A and B below, and the sub-processor list, complete the annexes. The supervisory authority is the one that oversees you.</li>
          <li><strong>United Kingdom:</strong> the same clauses, as changed by the UK International Data Transfer Addendum issued by the Information Commissioner. Either side may end the Addendum if its approved form changes.</li>
          <li><strong>Switzerland:</strong> the same clauses, read so that they refer to Swiss law and the Swiss Federal Data Protection and Information Commissioner.</li>
          <li><strong>Kenya and other countries:</strong> we protect the data to the standard of this DPA and will sign any further safeguard your law requires.</li>
        </ul>
        <p>If the Clauses and this DPA differ, the Clauses win.</p>
      </>
    ),
  },
  {
    id: "requests", title: "Requests from people",
    body: <p>If someone asks us about their data in your content, we&apos;ll pass the request to you promptly and won&apos;t answer it ourselves unless you ask us to. We&apos;ll help you find, correct, export or delete their data. If an authority asks for Client Data, we&apos;ll tell you first where the law allows, and share only what we must.</p>,
  },
  {
    id: "breach", title: "If something goes wrong",
    body: <p>If we learn of a breach affecting Client Data, we&apos;ll tell your company&apos;s admins without undue delay and within 48 hours. We&apos;ll say what happened, which data and roughly how many people are affected, what the likely effects are and what we are doing about it, and send more as we learn it. We&apos;ll help you with any notice you must give. Telling you isn&apos;t an admission of fault.</p>,
  },
  {
    id: "help", title: "Help and checks",
    body: (
      <>
        <p>We&apos;ll give you reasonable help with data protection impact assessments and questions from a regulator.</p>
        <p>We&apos;ll give you the information you need to show that we follow this DPA, and answer a reasonable security questionnaire once a year. If that isn&apos;t enough, or after a breach, or if a regulator requires it, you or an independent auditor bound to confidentiality may check our compliance. Give us 30 days&apos; notice where possible, do it in working hours, and don&apos;t look at other clients&apos; data. Each side pays its own costs, unless the check finds that we seriously broke this DPA.</p>
      </>
    ),
  },
  {
    id: "deletion", title: "When the work ends",
    body: <p>You can export your results at any time. Within 30 days of your written request, or of your account closing, we&apos;ll delete Client Data, or return it first if you ask. Copies in backups are removed as those backups expire. We may keep what a law requires, and billing and activity records that don&apos;t contain your content, and will keep protecting them.</p>,
  },
  {
    id: "liability", title: "Responsibility",
    body: <p>The limits in our terms of service apply to this DPA. They don&apos;t limit what either of us owes to a data subject or a regulator, or under the Standard Contractual Clauses.</p>,
  },
  {
    id: "annex-a", title: "Annex A: the processing",
    body: (
      <LegalTable
        head={["Item", "Details"]}
        rows={[
          ["Data exporter", "You, the company named on the account. Contact: the account's admins."],
          ["Data importer", <>{brand.legalName}. Contact: {mail}</>],
          ["Subject and purpose", "Having people evaluate, label, write and review content for your AI systems, and delivering the results."],
          ["What we do with it", "Receive, store, show to assigned trainers and reviewers, record answers, export, send to you, and delete."],
          ["Whose data", "People who appear in the content you send, such as your users, customers or staff."],
          ["Kinds of data", "Whatever you choose to include, such as names, contact details and messages in prompts and responses."],
          ["Special categories", "None, unless we agreed in writing."],
          ["How often and how long", "Continuously while you use the service, and until deletion as described above."],
          ["Sub-processors", <Link key="s" href="/security/sub-processors">The sub-processor list</Link>],
        ]}
      />
    ),
  },
  {
    id: "annex-b", title: "Annex B: security measures",
    body: (
      <ul>
        <li><strong>Encryption:</strong> all connections use HTTPS. Our database provider encrypts stored data.</li>
        <li><strong>Separation:</strong> each company&apos;s projects, tasks, results and API keys can only be reached by that company, the people on its projects and authorised staff.</li>
        <li><strong>Access:</strong> staff permissions follow their role and are checked on the server. Two-step sign-in is required for staff. Staff access is reviewed every three months.</li>
        <li><strong>Sign-in:</strong> passwords are stored only as hashes, accounts lock after repeated wrong tries, and companies can connect their own single sign-on.</li>
        <li><strong>API:</strong> keys are stored only as hashes, can be limited, expired and revoked, and requests are rate limited.</li>
        <li><strong>People:</strong> trainers pass an identity check and an assessment before client work, and agree to confidentiality.</li>
        <li><strong>Records:</strong> approvals, payments, exports and access changes are logged.</li>
        <li><strong>Changes:</strong> code is version controlled and tested automatically, and packages are checked for known security holes.</li>
        <li><strong>Recovery:</strong> our database provider keeps backups that allow recovery to an earlier point.</li>
      </ul>
    ),
  },
  {
    id: "contact", title: "Contact",
    body: <p>Write to {mail} with any question about this DPA, or if your company needs a signed copy or its own version.</p>,
  },
];

export default function DataProcessingPage() {
  return <LegalDocument title="Data processing agreement" summary="How we handle personal data in the work AI companies send us." sections={SECTIONS} />;
}
