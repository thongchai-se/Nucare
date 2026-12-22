CREATE TYPE "ServiceEvaluationStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CLOSED');

CREATE TABLE "ServiceEvaluation" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "questions" TEXT[],
    "collectComment" BOOLEAN NOT NULL DEFAULT false,
    "status" "ServiceEvaluationStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ServiceEvaluation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ServiceEvaluationResponse" (
    "id" TEXT NOT NULL,
    "evaluationId" TEXT NOT NULL,
    "studentId" TEXT,
    "comment" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ServiceEvaluationResponse_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ServiceEvaluationRating" (
    "responseId" TEXT NOT NULL,
    "questionIndex" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    CONSTRAINT "ServiceEvaluationRating_pkey" PRIMARY KEY ("responseId", "questionIndex"),
    CONSTRAINT "ServiceEvaluationRating_score_check" CHECK ("score" BETWEEN 0 AND 5)
);

CREATE INDEX "ServiceEvaluation_status_publishedAt_id_idx" ON "ServiceEvaluation"("status", "publishedAt", "id");
CREATE INDEX "ServiceEvaluation_createdAt_id_idx" ON "ServiceEvaluation"("createdAt", "id");
CREATE UNIQUE INDEX "ServiceEvaluationResponse_evaluationId_studentId_key" ON "ServiceEvaluationResponse"("evaluationId", "studentId");
CREATE INDEX "ServiceEvaluationResponse_studentId_idx" ON "ServiceEvaluationResponse"("studentId");
CREATE INDEX "ServiceEvaluationResponse_evaluationId_submittedAt_id_idx" ON "ServiceEvaluationResponse"("evaluationId", "submittedAt", "id");

ALTER TABLE "ServiceEvaluationResponse" ADD CONSTRAINT "ServiceEvaluationResponse_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "ServiceEvaluation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ServiceEvaluationResponse" ADD CONSTRAINT "ServiceEvaluationResponse_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ServiceEvaluationRating" ADD CONSTRAINT "ServiceEvaluationRating_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "ServiceEvaluationResponse"("id") ON DELETE CASCADE ON UPDATE CASCADE;
