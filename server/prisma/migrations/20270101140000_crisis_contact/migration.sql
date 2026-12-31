-- CreateEnum
CREATE TYPE "CrisisContactOutcome" AS ENUM ('SAFE', 'FALSE_ALARM', 'UNREACHABLE', 'CASE_OPENED');

-- AlterTable
ALTER TABLE "StudentWellnessTrendSummary" ADD COLUMN "resolvedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CrisisContact" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "outcome" "CrisisContactOutcome" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrisisContact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CrisisContact_studentId_createdAt_idx" ON "CrisisContact"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "CrisisContact_actorUserId_idx" ON "CrisisContact"("actorUserId");

-- AddForeignKey
ALTER TABLE "CrisisContact" ADD CONSTRAINT "CrisisContact_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrisisContact" ADD CONSTRAINT "CrisisContact_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
