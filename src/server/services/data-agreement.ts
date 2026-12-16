import { LEGAL_VERSION } from "@/config/legal";
import { prisma } from "@/lib/db/prisma";

export const DPA = "data_processing_agreement";

/** The record that a company accepted the data processing agreement: who, which version, and when. */
export const dpaAcceptance = () => ({ type: DPA, version: LEGAL_VERSION });

/** Whether any admin of this company has accepted it. Trial companies from before it existed haven't. */
export async function hasAcceptedDpa(organizationId: string): Promise<boolean> {
  const row = await prisma.auditLog.findFirst({ where: { organizationId, action: "org.data_agreement_accepted" }, select: { id: true } });
  return row !== null;
}

export async function recordDpaAcceptance(params: { organizationId: string; userId: string }) {
  await prisma.$transaction([
    prisma.consentRecord.create({ data: { userId: params.userId, ...dpaAcceptance() } }),
    prisma.auditLog.create({
      data: { actorId: params.userId, organizationId: params.organizationId, action: "org.data_agreement_accepted", entityType: "Organization", entityId: params.organizationId, metadata: { version: LEGAL_VERSION } },
    }),
  ]);
}
