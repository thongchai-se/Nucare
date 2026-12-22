BEGIN;

ALTER TABLE "User" ADD COLUMN "deactivatedAt" TIMESTAMP(3);

-- ไม่มีวันปิดจริงของบัญชีเดิม จึงใช้วันที่แก้ไขล่าสุดซึ่งไม่เร็วกว่าวันปิด
UPDATE "User" SET "deactivatedAt" = "updatedAt" WHERE NOT "isActive";

CREATE INDEX "User_role_isActive_deactivatedAt_idx" ON "User"("role", "isActive", "deactivatedAt");

COMMIT;
