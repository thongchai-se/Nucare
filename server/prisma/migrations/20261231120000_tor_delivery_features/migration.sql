-- คำขอแก้ไขข้อมูลส่วนบุคคล อีเมลประกาศ และการตั้งค่า SEO, Google Analytics กับเบอร์อาจารย์ในแชท AI
-- CreateEnum
CREATE TYPE "EmailBlastStatus" AS ENUM ('SENDING', 'COMPLETED');

-- AlterTable
ALTER TABLE "SiteSettings" ADD COLUMN     "counselorName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "counselorPhone" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "gaMeasurementId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "seoPages" JSONB;

-- CreateTable
CREATE TABLE "DataCorrectionRequest" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "reviewerId" TEXT,
    "status" "ErasureRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL,
    "reviewReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "DataCorrectionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailBlast" (
    "id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "status" "EmailBlastStatus" NOT NULL DEFAULT 'SENDING',
    "recipientCount" INTEGER NOT NULL,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailBlast_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DataCorrectionRequest_studentId_createdAt_idx" ON "DataCorrectionRequest"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "DataCorrectionRequest_reviewerId_idx" ON "DataCorrectionRequest"("reviewerId");

-- CreateIndex
CREATE INDEX "DataCorrectionRequest_status_createdAt_id_idx" ON "DataCorrectionRequest"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "EmailBlast_createdAt_idx" ON "EmailBlast"("createdAt");

-- CreateIndex
CREATE INDEX "EmailBlast_actorUserId_idx" ON "EmailBlast"("actorUserId");

-- AddForeignKey
ALTER TABLE "DataCorrectionRequest" ADD CONSTRAINT "DataCorrectionRequest_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataCorrectionRequest" ADD CONSTRAINT "DataCorrectionRequest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailBlast" ADD CONSTRAINT "EmailBlast_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
