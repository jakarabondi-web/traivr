CREATE TYPE "IdentityTriage" AS ENUM ('READY', 'LOOK', 'PROBLEM');

ALTER TABLE "identity_verifications"
  ADD COLUMN "submittedDetails" TEXT,
  ADD COLUMN "triage" "IdentityTriage",
  ADD COLUMN "precheck" JSONB,
  ADD COLUMN "precheckedAt" TIMESTAMP(3),
  ADD COLUMN "documentFaceAssetId" TEXT,
  ADD COLUMN "selfieFaceAssetId" TEXT,
  ADD COLUMN "claimedBy" TEXT,
  ADD COLUMN "claimedAt" TIMESTAMP(3);
