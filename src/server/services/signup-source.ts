import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";

import { prisma } from "@/lib/db/prisma";
import { parseSource, SOURCE_COOKIE } from "@/lib/signup-source";

async function remembered() {
  try {
    return parseSource((await cookies()).get(SOURCE_COOKIE)?.value);
  } catch {
    // Outside a request.
    return { ref: null, source: null };
  }
}

/** The campaign or site this visitor came from, if their link said. */
export async function readSource(): Promise<string | null> {
  return (await remembered()).source;
}

/** Fields to save on a new account: where they came from and who invited them. */
export async function signupFields(): Promise<{ signupSource: string | null; referredById: string | null }> {
  const { ref, source } = await remembered();
  const inviter = ref ? await prisma.user.findUnique({ where: { referralCode: ref }, select: { id: true } }) : null;
  return { signupSource: source, referredById: inviter?.id ?? null };
}

/** Letters that are hard to mix up when read aloud. */
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A person's invite code, made the first time it's needed. */
export async function referralCodeFor(userId: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { referralCode: true } });
  if (user.referralCode) return user.referralCode;
  const code = [...randomBytes(7)].map((b) => LETTERS[b % LETTERS.length]).join("");
  await prisma.user.updateMany({ where: { id: userId, referralCode: null }, data: { referralCode: code } });
  return (await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { referralCode: true } })).referralCode!;
}
