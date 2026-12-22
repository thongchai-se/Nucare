CREATE TYPE "CareTeacherKind" AS ENUM ('ADVISOR', 'INSTRUCTOR');

ALTER TABLE "CaseReferral"
  ADD COLUMN "senderTeacherKind" "CareTeacherKind",
  ADD COLUMN "hospitalReferredAt" TIMESTAMP(3);

ALTER TABLE "ConsultationRequest" ADD COLUMN "teacherKind" "CareTeacherKind";
ALTER TABLE "OpenConsultationRoom" ADD COLUMN "hospitalReferred" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "IdentifiedConsultationDailyTotal" (
  "day" DATE NOT NULL,
  "acceptedCount" INTEGER NOT NULL DEFAULT 0,
  "hospitalCount" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "IdentifiedConsultationDailyTotal_pkey" PRIMARY KEY ("day")
);

CREATE INDEX "CaseReferral_createdAt_idx" ON "CaseReferral"("createdAt");
CREATE INDEX "CaseReferral_hospitalReferredAt_idx" ON "CaseReferral"("hospitalReferredAt");
CREATE UNIQUE INDEX "CaseReferral_consultation_target_key"
  ON "CaseReferral"("sourceId", "target") WHERE "sourceType" = 'ConsultationRequest';
