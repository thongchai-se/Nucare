-- สีการติดตามของเคสและประวัติการติดตามแต่ละรอบ เคสเดิมไม่มีสีและใช้งานต่อได้ตามเดิม
CREATE TYPE "CareLevel" AS ENUM ('RED', 'ORANGE', 'YELLOW', 'GREEN');
ALTER TABLE "CaseReferral"
  ADD COLUMN "careLevel" "CareLevel",
  ADD COLUMN "followUpDays" INTEGER,
  ADD COLUMN "followUpDueAt" TIMESTAMP(3);
CREATE INDEX "CaseReferral_status_followUpDueAt_idx" ON "CaseReferral"("status", "followUpDueAt");

CREATE TABLE "CaseFollowUp" (
  "id" TEXT NOT NULL,
  "referralId" TEXT NOT NULL,
  "recordedByUserId" TEXT,
  "careLevel" "CareLevel" NOT NULL,
  "contactType" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "nextDueAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CaseFollowUp_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CaseFollowUp_referralId_fkey" FOREIGN KEY ("referralId") REFERENCES "CaseReferral"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CaseFollowUp_recordedByUserId_fkey" FOREIGN KEY ("recordedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "CaseFollowUp_referralId_createdAt_idx" ON "CaseFollowUp"("referralId", "createdAt");
CREATE INDEX "CaseFollowUp_recordedByUserId_idx" ON "CaseFollowUp"("recordedByUserId");
