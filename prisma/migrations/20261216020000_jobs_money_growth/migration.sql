ALTER TYPE "PayoutProvider" ADD VALUE IF NOT EXISTS 'WISE';
ALTER TYPE "PayoutProvider" ADD VALUE IF NOT EXISTS 'PAYPAL';

ALTER TABLE "organizations" ADD COLUMN "feePercent" INTEGER;
ALTER TABLE "projects" ADD COLUMN "autoMatch" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "dataset_items" ADD COLUMN "submissionId" TEXT;
CREATE UNIQUE INDEX "dataset_items_submissionId_key" ON "dataset_items"("submissionId");

ALTER TABLE "earnings" ADD COLUMN "submissionId" TEXT, ADD COLUMN "invoiceId" TEXT;
CREATE INDEX "earnings_projectId_invoiceId_idx" ON "earnings"("projectId", "invoiceId");
CREATE INDEX "earnings_submissionId_idx" ON "earnings"("submissionId");
ALTER TABLE "earnings" ADD CONSTRAINT "earnings_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "webhook_deliveries" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "nextAttemptAt" TIMESTAMP(3);
CREATE INDEX "webhook_deliveries_nextAttemptAt_idx" ON "webhook_deliveries"("nextAttemptAt");

ALTER TABLE "trainer_profiles" ADD COLUMN "profileUrl" TEXT;
ALTER TABLE "users" ADD COLUMN "referralCode" TEXT, ADD COLUMN "referredById" TEXT, ADD COLUMN "signupSource" TEXT;
CREATE UNIQUE INDEX "users_referralCode_key" ON "users"("referralCode");

CREATE TABLE "onboarding_reminders" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "stage" TEXT NOT NULL,
  "step" INTEGER NOT NULL,
  "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "onboarding_reminders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "onboarding_reminders_userId_stage_step_key" ON "onboarding_reminders"("userId", "stage", "step");

CREATE TABLE "sales_leads" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "workEmail" TEXT NOT NULL,
  "company" TEXT NOT NULL,
  "useCase" TEXT NOT NULL,
  "source" TEXT,
  "handledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_leads_pkey" PRIMARY KEY ("id")
);
