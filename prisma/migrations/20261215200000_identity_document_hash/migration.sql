ALTER TABLE "identity_verifications" ADD COLUMN "documentNumberHash" TEXT;
CREATE INDEX "identity_verifications_documentNumberHash_idx" ON "identity_verifications"("documentNumberHash");
