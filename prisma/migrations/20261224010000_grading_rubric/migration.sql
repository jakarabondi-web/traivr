-- Reviewer ratings for written exam answers. All nullable: nothing existing changes.
ALTER TABLE "assessment_responses" ADD COLUMN "rubric" JSONB;
ALTER TABLE "assessment_attempts" ADD COLUMN "writtenScore" DOUBLE PRECISION;
ALTER TABLE "assessment_attempts" ADD COLUMN "gradedAt" TIMESTAMP(3);
