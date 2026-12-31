-- CreateTable
CREATE TABLE "StudentMeeting" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "meetAt" TIMESTAMP(3) NOT NULL,
    "place" TEXT NOT NULL,
    "notifyInApp" BOOLEAN NOT NULL,
    "notifyEmail" BOOLEAN NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentMeeting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudentMeeting_studentId_meetAt_idx" ON "StudentMeeting"("studentId", "meetAt");

-- CreateIndex
CREATE INDEX "StudentMeeting_meetAt_idx" ON "StudentMeeting"("meetAt");

-- CreateIndex
CREATE INDEX "StudentMeeting_createdByUserId_idx" ON "StudentMeeting"("createdByUserId");

-- AddForeignKey
ALTER TABLE "StudentMeeting" ADD CONSTRAINT "StudentMeeting_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentMeeting" ADD CONSTRAINT "StudentMeeting_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

