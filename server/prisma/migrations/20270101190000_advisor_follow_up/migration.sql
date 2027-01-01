-- วันติดตามครั้งต่อไปที่อาจารย์ที่ปรึกษาเลือกหลังพูดคุย
ALTER TABLE "CareRecord"
  ADD COLUMN "progress" "CareProgress",
  ADD COLUMN "nextDueAt" TIMESTAMP(3),
  ADD COLUMN "nextDoneAt" TIMESTAMP(3);

CREATE INDEX "CareRecord_nextDoneAt_nextDueAt_idx" ON "CareRecord"("nextDoneAt", "nextDueAt");
