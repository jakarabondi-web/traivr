import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowRight, CheckCircle2 } from "lucide-react";

import { MarketingPageHero } from "@/components/marketing/page-hero";
import { RegistrationSteps } from "@/components/marketing/registration-steps";
import { Button } from "@/components/ui/button";
import { brand } from "@/config/brand";
import { SHARE_LINKS, isShareLinkSlug } from "@/lib/constants/share-links";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return Object.keys(SHARE_LINKS).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  if (!isShareLinkSlug(slug)) return {};
  const { title, description } = SHARE_LINKS[slug];
  const image = { url: `/share/${slug}.jpg`, width: 1200, height: 630, type: "image/jpeg", alt: `${brand.name}: ${title}` };
  return {
    title,
    description,
    // Five doors to the same application, so search engines index /apply only.
    alternates: { canonical: "/apply" },
    openGraph: { type: "website", siteName: brand.name, title, description, url: `/join/${slug}`, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

function StartButton() {
  return (
    <Button size="lg" variant="violet" className="w-full sm:w-auto" asChild>
      <Link href="/register?role=trainer">
        Start your application <ArrowRight className="size-4" />
      </Link>
    </Button>
  );
}

export default async function JoinPage({ params }: Props) {
  const { slug } = await params;
  if (!isShareLinkSlug(slug)) notFound();
  const { title, description } = SHARE_LINKS[slug];

  return (
    <>
      <MarketingPageHero eyebrow="Become an AI trainer" title={title} description={description} className="border-b-0 pb-8" />
      <div className="border-b border-border bg-surface px-4 pb-14 text-center">
        <StartButton />
      </div>
      <section className="py-16">
        <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8">
          <h2 className="mb-8 text-2xl font-semibold tracking-tight">How joining works</h2>
          <RegistrationSteps />
          <div className="mb-6 mt-8 flex items-start gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
            No cost to apply. Project pay rates are shown before you accept work. Availability and matching are not guaranteed.
          </div>
          <StartButton />
        </div>
      </section>
    </>
  );
}
