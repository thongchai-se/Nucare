ALTER TABLE "ServiceEvaluation"
  ADD COLUMN "audienceRoles" "Role"[] NOT NULL DEFAULT ARRAY['STUDENT'::"Role"],
  ADD COLUMN "opensAt" TIMESTAMP(3),
  ADD COLUMN "closesAt" TIMESTAMP(3);

UPDATE "ServiceEvaluation" SET "opensAt" = "publishedAt"
WHERE "status" <> 'DRAFT';

ALTER TABLE "ServiceEvaluation" ALTER COLUMN "audienceRoles" DROP DEFAULT;
ALTER TABLE "ServiceEvaluation"
  ADD CONSTRAINT "ServiceEvaluation_audience_check" CHECK (cardinality("audienceRoles") >= 1),
  ADD CONSTRAINT "ServiceEvaluation_window_check" CHECK ("closesAt" IS NULL OR ("opensAt" IS NOT NULL AND "closesAt" > "opensAt"));

DROP INDEX "ServiceEvaluation_status_publishedAt_id_idx";
CREATE INDEX "ServiceEvaluation_status_opensAt_id_idx" ON "ServiceEvaluation" ("status", "opensAt", "id");

ALTER TABLE "ServiceEvaluationResponse" RENAME COLUMN "studentId" TO "respondentId";
ALTER TABLE "ServiceEvaluationResponse" RENAME CONSTRAINT "ServiceEvaluationResponse_studentId_fkey" TO "ServiceEvaluationResponse_respondentId_fkey";
ALTER INDEX "ServiceEvaluationResponse_evaluationId_studentId_key" RENAME TO "ServiceEvaluationResponse_evaluationId_respondentId_key";
ALTER INDEX "ServiceEvaluationResponse_studentId_idx" RENAME TO "ServiceEvaluationResponse_respondentId_idx";
