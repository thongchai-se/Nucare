-- CreateEnum
CREATE TYPE "CarePlanOwner" AS ENUM ('CARER', 'STUDENT');

-- AlterTable
ALTER TABLE "CaseReferral" ADD COLUMN "carePlanGoal" TEXT;

-- CreateTable
CREATE TABLE "CarePlanStep" (
    "id" TEXT NOT NULL,
    "referralId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "owner" "CarePlanOwner" NOT NULL,
    "dueAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "result" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CarePlanStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CarePlanStep_referralId_position_idx" ON "CarePlanStep"("referralId", "position");

-- AddForeignKey
ALTER TABLE "CarePlanStep" ADD CONSTRAINT "CarePlanStep_referralId_fkey" FOREIGN KEY ("referralId") REFERENCES "CaseReferral"("id") ON DELETE CASCADE ON UPDATE CASCADE;
