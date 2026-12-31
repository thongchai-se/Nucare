-- วันเริ่มภาคเรียนรายปีที่ผู้ดูแลระบบตั้ง ปีที่ไม่มีแถวใช้ค่าเริ่มต้นของระบบ
CREATE TABLE "AcademicTermCalendar" (
    "academicYear" INTEGER NOT NULL,
    "firstStart" DATE NOT NULL,
    "secondStart" DATE NOT NULL,
    "summerStart" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcademicTermCalendar_pkey" PRIMARY KEY ("academicYear")
);
