/**
 * Trainer-recruiting links made for sharing in chats (traivr.com/join/<slug>).
 * Each has its own preview card in public/share/<slug>.jpg — 1200x630 and kept
 * well under 300 KB, because WhatsApp skips large preview images.
 * Claims here must stay true to the real application flow
 * (see registration-steps.tsx).
 */
export const SHARE_LINKS = {
  worldwide: {
    title: "AI trainers wanted, worldwide",
    description: "Work online from wherever you are. Free to apply.",
  },
  experts: {
    title: "Your expertise can teach AI",
    description: "Medicine, law, finance, software, languages and more. Free to apply.",
  },
  flexible: {
    title: "Train AI on your own hours",
    description: "You choose when you work. No fixed shifts. Free to apply.",
  },
  pay: {
    title: "See the pay before you say yes",
    description: "Train AI online, with the pay shown before you accept a project. Free to apply.",
  },
  everyone: {
    title: "Can you spot the better answer?",
    description: "That’s AI training. No specialist field needed. Free to apply.",
  },
} as const;

export type ShareLinkSlug = keyof typeof SHARE_LINKS;

export const isShareLinkSlug = (slug: string): slug is ShareLinkSlug => Object.hasOwn(SHARE_LINKS, slug);
