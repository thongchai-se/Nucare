ALTER TABLE "CaseReferral" ALTER COLUMN "advisorId" DROP NOT NULL;
ALTER TABLE "CaseReferral" ADD COLUMN "requestedSpecialistId" TEXT,
ADD COLUMN "studentRequestNote" TEXT;
CREATE INDEX "CaseReferral_requestedSpecialistId_status_idx" ON "CaseReferral"("requestedSpecialistId", "status");
ALTER TABLE "CaseReferral" ADD CONSTRAINT "CaseReferral_requestedSpecialistId_fkey"
  FOREIGN KEY ("requestedSpecialistId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
