import type { Metadata } from "next";
import Link from "next/link";

import { LegalDocument, LegalTable, type LegalSection } from "@/components/marketing/legal-document";
import { brand } from "@/config/brand";

export const metadata: Metadata = {
  title: "Cookie policy",
  description: "The few cookies Traivr uses, all needed to sign you in and keep your account safe. No advertising or tracking cookies.",
};

// True only while no analytics or advertising script from another company is
// installed and our own visit counter (src/app/api/t) stores nothing in the
// browser. Adding a cookie or a third-party script means updating this page
// and asking visitors for consent first.
const SECTIONS: LegalSection[] = [
  {
    id: "short", title: "The short version",
    body: <p>{brand.name} uses cookies to sign you in, keep your account safe, and remember who invited you. We don&apos;t use advertising or analytics cookies, and we don&apos;t follow you to other sites. We do count visits to our own pages, without cookies and without saving anything in your browser. Our <Link href="/legal/privacy">privacy policy</Link> explains how.</p>,
  },
  {
    id: "cookies", title: "Cookies we use",
    body: (
      <>
        <p>Cookies are small files a site stores in your browser. Names can start with “__Secure-” or “__Host-”.</p>
        <LegalTable
          head={["Cookie", "What it does", "How long it lasts"]}
          rows={[
            ["authjs.session-token", "Keeps you signed in", "Up to 8 hours after you were last active"],
            ["authjs.csrf-token", "Stops other sites from submitting forms as you", "Until you close your browser"],
            ["authjs.callback-url", "Returns you to the page you wanted after signing in", "Until you close your browser"],
            ["traivr_from", "Set only if you follow an invite or campaign link. Remembers that link, so the person who invited you gets the credit", "30 days"],
            ["Temporary sign-in cookies", "Protect sign-in with Google or your company's login", "A few minutes"],
          ]}
        />
      </>
    ),
  },
  {
    id: "storage", title: "Other things saved in your browser",
    body: (
      <>
        <ul>
          <li><strong>Light or dark mode,</strong> so the site looks the way you chose.</li>
          <li><strong>Unfinished task answers,</strong> so you don&apos;t lose work if the page closes. They are removed when you submit.</li>
        </ul>
        <p>These stay on your device until you clear them.</p>
      </>
    ),
  },
  {
    id: "google", title: "Signing in with Google",
    body: <p>If you choose “Continue with Google”, you go to Google&apos;s own page, where Google sets its own cookies under its own policy.</p>,
  },
  {
    id: "control", title: "How to remove them",
    body: <p>You can delete or block cookies in your browser&apos;s settings. If you block ours, you won&apos;t be able to sign in, but you can still read our public pages.</p>,
  },
  {
    id: "changes", title: "Changes",
    body: <p>If we ever want to use optional cookies, we&apos;ll update this page and ask you first. Questions: <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>. Our <Link href="/legal/privacy">privacy policy</Link> covers everything else.</p>,
  },
];

export default function CookiesPage() {
  return <LegalDocument title="Cookie policy" summary="To sign you in and remember who invited you. No advertising or tracking across sites." sections={SECTIONS} />;
}
