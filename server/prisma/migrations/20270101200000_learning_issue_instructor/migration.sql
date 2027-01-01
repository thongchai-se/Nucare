-- อาจารย์ผู้สอนหรือนิเทศที่ที่ปรึกษาเลือกประสาน ว่างเมื่อใช้ผู้แจ้งหรือที่ปรึกษาประสานเอง
ALTER TABLE "LearningIssue" ADD COLUMN "instructorId" TEXT;

CREATE INDEX "LearningIssue_instructorId_createdAt_idx" ON "LearningIssue"("instructorId", "createdAt");

ALTER TABLE "LearningIssue" ADD CONSTRAINT "LearningIssue_instructorId_fkey"
  FOREIGN KEY ("instructorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
