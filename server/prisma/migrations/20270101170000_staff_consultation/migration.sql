-- เรื่องที่งานพัฒนานักศึกษากับอาจารย์คุยกันโดยตรง
CREATE TYPE "StaffConsultationSide" AS ENUM ('TEACHER', 'STUDENT_DEVELOPMENT');
CREATE TYPE "StaffConsultationStatus" AS ENUM ('WAITING_STUDENT_DEVELOPMENT', 'WAITING_TEACHER', 'CLOSED');

CREATE TABLE "StaffConsultation" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "teacherId" TEXT NOT NULL,
  "openedBy" "StaffConsultationSide" NOT NULL,
  "teacherKind" "CareTeacherKind" NOT NULL,
  "isUrgent" BOOLEAN NOT NULL DEFAULT false,
  "status" "StaffConsultationStatus" NOT NULL,
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StaffConsultation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StaffConsultationMessage" (
  "id" TEXT NOT NULL,
  "consultationId" TEXT NOT NULL,
  "authorId" TEXT,
  "side" "StaffConsultationSide" NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StaffConsultationMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StaffConsultation_status_updatedAt_idx" ON "StaffConsultation"("status", "updatedAt");
CREATE INDEX "StaffConsultation_teacherId_status_updatedAt_idx" ON "StaffConsultation"("teacherId", "status", "updatedAt");
CREATE INDEX "StaffConsultation_studentId_createdAt_idx" ON "StaffConsultation"("studentId", "createdAt");
CREATE INDEX "StaffConsultation_createdAt_idx" ON "StaffConsultation"("createdAt");
CREATE INDEX "StaffConsultationMessage_consultationId_createdAt_idx" ON "StaffConsultationMessage"("consultationId", "createdAt");
CREATE INDEX "StaffConsultationMessage_authorId_idx" ON "StaffConsultationMessage"("authorId");

ALTER TABLE "StaffConsultation" ADD CONSTRAINT "StaffConsultation_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StaffConsultation" ADD CONSTRAINT "StaffConsultation_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffConsultationMessage" ADD CONSTRAINT "StaffConsultationMessage_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "StaffConsultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StaffConsultationMessage" ADD CONSTRAINT "StaffConsultationMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
