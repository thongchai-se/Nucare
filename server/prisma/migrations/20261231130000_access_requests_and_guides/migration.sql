-- คำขอเข้าใช้ระบบ ชนิดกิจกรรมกับความก้าวหน้าในบันทึกหลังพบ วิดีโอสอนใช้งาน และส่วนของหน้าแรกที่ปิดได้
-- CreateEnum
CREATE TYPE "CareActivityType" AS ENUM ('COUNSELING', 'REHABILITATION');

-- CreateEnum
CREATE TYPE "CareProgress" AS ENUM ('BETTER', 'SAME', 'WORSE');

-- AlterTable
ALTER TABLE "SpecializedCareRecord" ADD COLUMN     "activityType" "CareActivityType",
ADD COLUMN     "progress" "CareProgress";

-- AlterTable
ALTER TABLE "SiteSettings" ADD COLUMN     "advisorGuideUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hiddenHomeSections" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "mentalHealthGuideUrl" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "AccessRequest" (
    "id" TEXT NOT NULL,
    "ssoIssuer" TEXT NOT NULL,
    "ssoSubject" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT,
    "studentId" TEXT,
    "employeeId" TEXT,
    "status" "ErasureRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewerId" TEXT,
    "reviewReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "AccessRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AccessRequest_status_createdAt_id_idx" ON "AccessRequest"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "AccessRequest_reviewerId_idx" ON "AccessRequest"("reviewerId");

-- CreateIndex
CREATE UNIQUE INDEX "AccessRequest_ssoIssuer_ssoSubject_key" ON "AccessRequest"("ssoIssuer", "ssoSubject");

-- AddForeignKey
ALTER TABLE "AccessRequest" ADD CONSTRAINT "AccessRequest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
