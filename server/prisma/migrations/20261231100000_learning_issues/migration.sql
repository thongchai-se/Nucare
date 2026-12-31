-- ปัญหาการเรียนและการฝึกปฏิบัติที่อาจารย์แจ้ง พร้อมขั้นตอนของแผนช่วยเหลือ
-- CreateEnum
CREATE TYPE "LearningIssueType" AS ENUM ('COURSE', 'PRACTICE');

-- CreateEnum
CREATE TYPE "LearningIssueCategory" AS ENUM ('ABSENCE', 'PERFORMANCE', 'ASSIGNMENT', 'ADJUSTMENT', 'REGISTRATION', 'OTHER');

-- CreateEnum
CREATE TYPE "LearningStepOwner" AS ENUM ('STUDENT', 'ADVISOR', 'INSTRUCTOR', 'REGISTRAR');

-- CreateTable
CREATE TABLE "LearningIssue" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "type" "LearningIssueType" NOT NULL,
    "category" "LearningIssueCategory" NOT NULL,
    "courseCode" TEXT,
    "courseName" TEXT NOT NULL,
    "practiceSite" TEXT,
    "absenceCount" INTEGER,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "details" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByUserId" TEXT,
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearningIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningPlanStep" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "owner" "LearningStepOwner" NOT NULL,
    "dueAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "result" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearningPlanStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LearningIssue_studentId_resolvedAt_createdAt_idx" ON "LearningIssue"("studentId", "resolvedAt", "createdAt");

-- CreateIndex
CREATE INDEX "LearningIssue_reporterId_createdAt_idx" ON "LearningIssue"("reporterId", "createdAt");

-- CreateIndex
CREATE INDEX "LearningIssue_resolvedByUserId_idx" ON "LearningIssue"("resolvedByUserId");

-- CreateIndex
CREATE INDEX "LearningIssue_occurredAt_idx" ON "LearningIssue"("occurredAt");

-- CreateIndex
CREATE INDEX "LearningPlanStep_issueId_createdAt_idx" ON "LearningPlanStep"("issueId", "createdAt");

-- AddForeignKey
ALTER TABLE "LearningIssue" ADD CONSTRAINT "LearningIssue_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningIssue" ADD CONSTRAINT "LearningIssue_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningIssue" ADD CONSTRAINT "LearningIssue_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningPlanStep" ADD CONSTRAINT "LearningPlanStep_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "LearningIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
