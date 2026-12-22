CREATE TYPE "ErasureRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "HealthDataConsent" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HealthDataConsent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ErasureRequest" (
    "id" TEXT NOT NULL,
    "studentId" TEXT,
    "reviewerId" TEXT,
    "status" "ErasureRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "reviewReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "profileCleanupKey" TEXT,
    CONSTRAINT "ErasureRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "User_role_isActive_updatedAt_idx" ON "User"("role", "isActive", "updatedAt");
CREATE INDEX "HealthDataConsent_studentId_createdAt_idx" ON "HealthDataConsent"("studentId", "createdAt");
CREATE INDEX "ErasureRequest_studentId_createdAt_idx" ON "ErasureRequest"("studentId", "createdAt");
CREATE INDEX "ErasureRequest_reviewerId_idx" ON "ErasureRequest"("reviewerId");
CREATE INDEX "ErasureRequest_status_createdAt_id_idx" ON "ErasureRequest"("status", "createdAt", "id");
CREATE UNIQUE INDEX "ErasureRequest_one_pending_per_student_idx" ON "ErasureRequest"("studentId") WHERE "status" = 'PENDING';

ALTER TABLE "HealthDataConsent" ADD CONSTRAINT "HealthDataConsent_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ErasureRequest" ADD CONSTRAINT "ErasureRequest_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ErasureRequest" ADD CONSTRAINT "ErasureRequest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
