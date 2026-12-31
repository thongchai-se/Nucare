-- อาการ ประเด็นติดตาม และผลลัพธ์ สำหรับหน้าติดตามของงานพัฒนานักศึกษา
ALTER TABLE "CaseFollowUp"
  ADD COLUMN "symptoms" TEXT,
  ADD COLUMN "issue" TEXT,
  ADD COLUMN "outcome" TEXT,
  ALTER COLUMN "note" DROP NOT NULL;
