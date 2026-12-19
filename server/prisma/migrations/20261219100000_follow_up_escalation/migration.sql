ALTER TABLE "CaseReferral" ADD COLUMN "openedToTeamAt" TIMESTAMP(3);
ALTER TABLE "Alert"
  ADD COLUMN "escalationCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastEscalatedAt" TIMESTAMP(3),
  ADD COLUMN "isEscalation" BOOLEAN NOT NULL DEFAULT false;

-- สำเนาเดิมที่ไม่มีรหัสผลถูกสร้างพร้อมกันใน createMany เดียว รวมแถวที่รับเรื่องแล้วด้วย
WITH legacy AS (
  SELECT id, min(id) OVER (PARTITION BY "studentId", "createdAt") AS batch
  FROM "Alert"
  WHERE type = 'HIGH_RISK_SCREENING' AND "sourceType" = 'StudentAssessment' AND "sourceId" IS NULL
)
UPDATE "Alert" a SET "sourceId" = 'legacy:' || legacy.batch
FROM legacy WHERE a.id = legacy.id;

-- ผลค้างเดิมใช้ช่วงเวลาเริ่มต้นก่อนเปิดใช้งานการตั้งค่าใหม่
UPDATE "Alert" SET "dueAt" = "createdAt" + INTERVAL '24 hours'
WHERE type = 'HIGH_RISK_SCREENING' AND status = 'OPEN' AND "dueAt" IS NULL;

CREATE INDEX "Alert_type_status_dueAt_idx" ON "Alert" ("type", "status", "dueAt");
CREATE INDEX "Alert_type_sourceType_sourceId_studentId_idx" ON "Alert" ("type", "sourceType", "sourceId", "studentId");
CREATE INDEX "CaseReferral_team_queue_idx" ON "CaseReferral" ("target", "status", "openedToTeamAt", "createdAt");
