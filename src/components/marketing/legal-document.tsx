import type { ReactNode } from "react";

import { MarketingPageHero } from "@/components/marketing/page-hero";
import { LEGAL_UPDATED } from "@/config/legal";

export type LegalSection = { id: string; title: string; body: ReactNode };

/** Long legal text, set for reading: short measure, real headings, and a linked contents list. */
export function LegalDocument({ title, summary, sections }: { title: string; summary: string; sections: LegalSection[] }) {
  return (
    <>
      <MarketingPageHero eyebrow="Legal" title={title} description={summary} />
      <section className="py-12 sm:py-16">
        <div className="mx-auto max-w-2xl px-4 sm:px-6">
          <p className="text-sm text-muted-foreground">Last updated {LEGAL_UPDATED}</p>
          <nav aria-label="Contents" className="mt-6 rounded-lg border border-border bg-surface p-5">
            <p className="font-semibold">On this page</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-primary marker:text-muted-foreground">
              {sections.map((s) => (
                <li key={s.id}><a href={`#${s.id}`} className="inline-block py-1 underline-offset-4 hover:underline">{s.title}</a></li>
              ))}
            </ol>
          </nav>
          <div className="mt-10 space-y-10 leading-relaxed [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4 [&_li]:pl-1 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id} className="scroll-mt-28 space-y-4">
                <h2 className="text-xl font-semibold tracking-tight">{i + 1}. {s.title}</h2>
                {s.body}
              </section>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

/** A table that scrolls inside itself on a phone. */
export function LegalTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border" tabIndex={0} role="region" aria-label={head.join(", ")}>
      <table className="w-full table-fixed text-left text-sm">
        <thead className="border-b border-border bg-surface"><tr>{head.map((h) => <th key={h} scope="col" className="px-3 py-3 font-semibold sm:px-4">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, i) => <tr key={i} className="align-top">{r.map((c, j) => <td key={j} className="break-words px-3 py-3 sm:px-4">{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}
