ALTER TABLE "identity_verifications"
  ADD COLUMN "captureMethod" TEXT,
  ADD COLUMN "livenessAssetIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
