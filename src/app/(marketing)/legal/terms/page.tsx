import type { Metadata } from "next";
import Link from "next/link";

import { LegalDocument, type LegalSection } from "@/components/marketing/legal-document";
import { brand } from "@/config/brand";

export const metadata: Metadata = {
  title: "Terms of service and contractor agreement",
  description: "The agreement between Traivr and the people and companies who use it, including how trainers work as independent contractors and get paid.",
};

const mail = <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>;

const SECTIONS: LegalSection[] = [
  {
    id: "agreement", title: "This agreement",
    body: (
      <>
        <p>These terms are an agreement between you and {brand.legalName} (“we”). You accept them when you create an account or use {brand.domain}. If you accept for a company, you confirm you&apos;re allowed to do so, and “you” includes that company.</p>
        <ul>
          <li>Sections 1 to 4 and 11 to 16 apply to everyone.</li>
          <li>Sections 5 to 9 are the <strong>Independent Contractor Agreement</strong> and apply to trainers and other experts.</li>
          <li>Section 10 applies to AI companies. If a company has a signed contract with us, that contract wins where the two differ.</li>
        </ul>
      </>
    ),
  },
  {
    id: "account", title: "Your account",
    body: (
      <ul>
        <li>You must be 18 or older and legally able to make this agreement.</li>
        <li>Give true information and keep it up to date.</li>
        <li>An account belongs to one person. Don&apos;t share it, sell it or let someone else work through it.</li>
        <li>Keep your password safe, and tell us quickly at {mail} if you think someone else got in.</li>
      </ul>
    ),
  },
  {
    id: "rules", title: "Rules for using the service",
    body: (
      <>
        <p>You agree not to:</p>
        <ul>
          <li>break the law or another person&apos;s rights</li>
          <li>use someone else&apos;s identity, or a false, altered or borrowed ID</li>
          <li>hide your location to get work you aren&apos;t eligible for</li>
          <li>try to get into data, accounts or systems that aren&apos;t yours</li>
          <li>upload harmful code, or overload or copy the service</li>
          <li>harass or threaten anyone</li>
        </ul>
      </>
    ),
  },
  {
    id: "privacy", title: "Privacy",
    body: <p>Our <Link href="/legal/privacy">privacy policy</Link> explains how we use personal data, including ID and face checks. We ask for separate consent before any face check.</p>,
  },
  {
    id: "contractor", title: "Trainers: you are an independent contractor",
    body: (
      <>
        <p>You work for yourself. These terms don&apos;t make you our employee, agent or partner, or an employee of any AI company on {brand.name}. That means:</p>
        <ul>
          <li>you choose whether to take a project or task, and when and where you work</li>
          <li>you use your own equipment and internet connection</li>
          <li>you can work for others, including our competitors, as long as you keep confidential information private</li>
          <li>you don&apos;t receive employee benefits such as paid leave or insurance from us</li>
          <li>you are responsible for your own taxes, registrations and insurance, and for being allowed to work where you are</li>
        </ul>
        <p>We don&apos;t promise any amount of work. If the law where you live gives you rights that can&apos;t be signed away, you keep them.</p>
      </>
    ),
  },
  {
    id: "joining", title: "Trainers: joining and staying eligible",
    body: <p>Before client work you complete an application, an assessment, a readiness program and an identity check. Passing one step doesn&apos;t guarantee approval. Identity checks expire and must be repeated. Projects can have their own requirements, such as skills, quality scores or country.</p>,
  },
  {
    id: "work", title: "Trainers: doing the work",
    body: (
      <>
        <ul>
          <li>Do the work yourself, carefully, and follow the project&apos;s instructions.</li>
          <li>Don&apos;t use AI tools to produce your answers unless the project says you may.</li>
          <li>Don&apos;t copy other people&apos;s work or submit anything you have no right to use.</li>
        </ul>
        <p>Work is reviewed, and may be checked against tasks with known answers. It can be approved, returned for changes or rejected. If you disagree with a review, you can appeal from your quality page and a person will decide.</p>
        <p>Some projects contain upsetting material. We try to label these, and you can turn them down.</p>
      </>
    ),
  },
  {
    id: "pay", title: "Trainers: pay",
    body: (
      <>
        <ul>
          <li>You see the pay for a project before you accept it. A later change doesn&apos;t apply to work you&apos;ve already submitted.</li>
          <li>You earn the pay when your work is approved. Your earnings page shows what is approved, pending and paid.</li>
          <li>You can ask for a payout of approved earnings. We check the request, then send it using a payout method available in your country.</li>
          <li>If a payout method isn&apos;t available or a payment fails, we still owe you the approved amount. We&apos;ll work with you on another way to pay it.</li>
          <li>We&apos;ll show you any fee we charge before you confirm a payout. Your bank or payment provider may charge its own fee or set the exchange rate.</li>
          <li>We may hold a payment while we look into suspected fraud, a false identity or broken rules. We&apos;ll tell you why, unless the law stops us, and decide as quickly as we reasonably can.</li>
          <li>We may correct a payment made by mistake. We&apos;ll explain any correction to you first.</li>
        </ul>
        <p>If you think your pay is wrong, write to us through support or at {mail}.</p>
      </>
    ),
  },
  {
    id: "ownership", title: "Trainers: ownership and confidentiality",
    body: (
      <>
        <p><strong>Ownership.</strong> When your work is approved, you transfer all rights in it to the AI company the project is for, as far as the law allows, in return for your pay. Where a right can&apos;t be transferred, you give that company a permanent, worldwide licence to use the work without further payment. Work that is rejected and not paid for stays yours, though we may keep a copy for quality checks, appeals and records.</p>
        <p>Your skills, general knowledge and anything you made before or outside {brand.name} stay yours.</p>
        <p><strong>Confidentiality.</strong> Project instructions, prompts, AI answers, files and client names that you see on {brand.name} are confidential. Don&apos;t copy, share, post or use them for anything but the project. This continues after you leave, for as long as the information isn&apos;t public. It doesn&apos;t stop you from reporting something unlawful to the authorities, or from discussing your own pay and conditions.</p>
      </>
    ),
  },
  {
    id: "companies", title: "AI companies",
    body: (
      <ul>
        <li><strong>Your content:</strong> you keep your rights in what you upload. You let us, and the trainers on your projects, use it to deliver the work. You confirm you have the right to share it.</li>
        <li><strong>Personal and sensitive content:</strong> don&apos;t upload people&apos;s personal data unless the project needs it and the law allows it. Our <Link href="/legal/data-processing">data processing agreement</Link> is part of these terms and covers any personal data you send. Tell us before launch if a project contains upsetting, dangerous or regulated material.</li>
        <li><strong>The results:</strong> you own approved work once you have paid for it.</li>
        <li><strong>Paying us:</strong> you pay the prices in your quote or project, plus any tax that applies, by the date on the invoice. If a payment is late, we may pause your projects after telling you.</li>
        <li><strong>Fair treatment:</strong> review work honestly and by the instructions you gave. Don&apos;t contact trainers to pay them outside {brand.name} for work you found through us, unless we agree in writing.</li>
        <li><strong>Service levels:</strong> our <Link href="/legal/sla">service level agreement</Link> applies to paid plans.</li>
      </ul>
    ),
  },
  {
    id: "our-rights", title: "Our service",
    body: <p>We own the {brand.name} site, software and name. You may use them only as these terms allow. We may improve, change or stop parts of the service. If we stop something you rely on, we&apos;ll give reasonable notice when we can. If you send us ideas, we may use them without owing you anything.</p>,
  },
  {
    id: "ending", title: "Ending or pausing an account",
    body: (
      <>
        <p>You can stop at any time by writing to {mail}. We may pause or close an account that breaks these terms, puts others at risk, or must be closed by law. Unless it&apos;s urgent, we&apos;ll tell you why first and give you a chance to respond. You can ask for a person to look at the decision again.</p>
        <p>Closing an account doesn&apos;t cancel approved pay you&apos;re owed, except an amount earned through fraud. Sections on ownership, confidentiality, payment and responsibility continue afterwards.</p>
      </>
    ),
  },
  {
    id: "responsibility", title: "What we are responsible for",
    body: (
      <>
        <p>We work to keep the service accurate and available, but we provide it as it is. We can&apos;t promise it will never have errors or interruptions, or that the work will suit every purpose.</p>
        <p>As far as the law allows, we aren&apos;t responsible for lost profits or data, or for losses neither of us could reasonably have expected. Our total responsibility for all claims in any 12 months is limited to the larger of US$100 or the amount we paid you, or you paid us, in those 12 months.</p>
        <p>Nothing here limits responsibility for fraud, for death or injury caused by negligence, for approved pay we owe you, or for anything else the law doesn&apos;t allow us to limit.</p>
      </>
    ),
  },
  {
    id: "disputes", title: "Disagreements and the law that applies",
    body: <p>Please write to {mail} first, so we can try to fix the problem. We&apos;ll answer within 30 days. If that doesn&apos;t work, either of us can go to a court that has authority over the matter. The law of the place where {brand.legalName} is established applies, but you keep any protection that the law where you live gives you and that can&apos;t be changed by agreement.</p>,
  },
  {
    id: "changes", title: "Changes to these terms",
    body: <p>We may update these terms. We&apos;ll change the date at the top and, if a change matters, email you at least 14 days before it starts, unless the law needs it sooner. If you don&apos;t agree, you can close your account before then. A change never reduces pay for work you&apos;ve already submitted.</p>,
  },
  {
    id: "contact", title: "Contact",
    body: <p>Write to {mail}. If one part of these terms can&apos;t be enforced, the rest still applies.</p>,
  },
];

export default function TermsPage() {
  return (
    <LegalDocument
      title="Terms of service and contractor agreement"
      summary="The agreement between you and us, including how trainers work and get paid."
      sections={SECTIONS}
    />
  );
}
