-- รหัสผ่านของบัญชีทั่วไปคิดจากรหัสนักศึกษาหรืออีเมล จึงเก็บรหัสเฉพาะผู้ดูแลระบบ และไม่มีการบังคับเปลี่ยนรหัส
ALTER TABLE "User" ALTER COLUMN "password" DROP NOT NULL;
ALTER TABLE "User" DROP COLUMN "mustChangePassword";

-- ค่า SSO และอีเมลที่ผู้ดูแลตั้งจากหน้าเว็บ
CREATE TABLE "IntegrationSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationSetting_pkey" PRIMARY KEY ("key")
);
