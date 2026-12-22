-- ผูกบัญชีเดิมกับผู้ใช้ของระบบ SSO
ALTER TABLE "User" ADD COLUMN "ssoIssuer" TEXT, ADD COLUMN "ssoSubject" TEXT;
CREATE UNIQUE INDEX "User_ssoIssuer_ssoSubject_key" ON "User"("ssoIssuer", "ssoSubject");
