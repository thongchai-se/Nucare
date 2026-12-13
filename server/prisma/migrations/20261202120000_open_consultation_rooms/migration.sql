CREATE TYPE "OpenConsultationMode" AS ENUM ('ANONYMOUS', 'IDENTIFIED');
CREATE TYPE "OpenConsultationAuthor" AS ENUM ('STUDENT', 'SPECIALIST');

CREATE TABLE "OpenConsultationRoom" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "specialistId" TEXT,
    "mode" "OpenConsultationMode" NOT NULL,
    "lastSequence" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OpenConsultationRoom_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OpenConsultationRoom_distinct_participants" CHECK ("studentId" <> "specialistId")
);

CREATE TABLE "OpenConsultationMessage" (
    "roomId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "author" "OpenConsultationAuthor" NOT NULL,
    "clientMessageId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpenConsultationMessage_pkey" PRIMARY KEY ("roomId", "sequence")
);

CREATE UNIQUE INDEX "OpenConsultationRoom_studentId_key" ON "OpenConsultationRoom"("studentId");
CREATE UNIQUE INDEX "OpenConsultationRoom_specialistId_key" ON "OpenConsultationRoom"("specialistId");
CREATE INDEX "OpenConsultationRoom_specialistId_createdAt_id_idx" ON "OpenConsultationRoom"("specialistId", "createdAt", "id");
CREATE INDEX "OpenConsultationRoom_expiresAt_idx" ON "OpenConsultationRoom"("expiresAt");
CREATE UNIQUE INDEX "OpenConsultationMessage_roomId_author_clientMessageId_key" ON "OpenConsultationMessage"("roomId", "author", "clientMessageId");

ALTER TABLE "OpenConsultationRoom" ADD CONSTRAINT "OpenConsultationRoom_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpenConsultationRoom" ADD CONSTRAINT "OpenConsultationRoom_specialistId_fkey"
    FOREIGN KEY ("specialistId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpenConsultationMessage" ADD CONSTRAINT "OpenConsultationMessage_roomId_fkey"
    FOREIGN KEY ("roomId") REFERENCES "OpenConsultationRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
