ALTER TABLE "EmergencyCase"
  ADD COLUMN "requestKey" TEXT,
  ADD COLUMN "notifiedCount" INTEGER;
CREATE UNIQUE INDEX "EmergencyCase_studentId_requestKey_key"
  ON "EmergencyCase"("studentId", "requestKey");
