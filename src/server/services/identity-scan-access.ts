import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { openHandoff } from "@/lib/identity/handoff";

export type Scanner = { id: string; email: string; firstName: string; lastName: string; viaPhone: boolean };

/** Whose ID is being scanned: the signed-in person, or the one whose computer showed this phone its code. */
export async function scannerFor(token: string | null): Promise<Scanner | null> {
  const handoff = token ? openHandoff(token) : null;
  if (token && !handoff) return null;
  const userId = handoff?.userId ?? (await auth())?.user?.id;
  if (!userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, firstName: true, lastName: true, status: true, identityVerification: { select: { attempts: true } } },
  });
  if (!user || user.status !== "ACTIVE") return null;
  if (handoff && (user.identityVerification?.attempts ?? 0) !== handoff.attempts) return null;
  return { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, viaPhone: Boolean(handoff) };
}
