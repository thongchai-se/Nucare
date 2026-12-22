-- ข้อความที่ผู้รับเคสฝากถึงอาจารย์เมื่อปิดเคส เคสเดิมไม่มีข้อความและใช้งานต่อได้ตามเดิม
ALTER TABLE "CaseReferral" ADD COLUMN "advisorMessage" TEXT;

-- ข้อท้ายของ GHQ-28 ถามว่าต้องการให้ใครช่วยเรื่องใด เดิมไม่ได้บันทึกคำตอบจึงไม่มีใครเห็น
-- หน้าแบบประเมินบอกนักศึกษาก่อนตอบว่าใครจะเห็นข้อนี้ จึงมีผลกับคำตอบที่ส่งหลังจากนี้เท่านั้น
UPDATE "SurveyQuestion" AS q
SET "retainAnswer" = true
FROM "Survey" AS s
WHERE q."surveyId" = s.id
  AND s."instrumentCode" = 'GHQ28'
  AND q."type" = 'TEXTAREA'
  AND q."prompt" LIKE '%ต้องการรับความช่วยเหลือ%';

-- นัดที่ค้างจากเคสที่ปิดไปแล้ว นักศึกษายังเห็นในปฏิทินและยังได้รับการเตือน
UPDATE "MentalHealthAppointment" AS a
SET "status" = 'CANCELLED', "cancelledAt" = CURRENT_TIMESTAMP, "updatedAt" = CURRENT_TIMESTAMP
FROM "CaseReferral" AS r
WHERE a."referralId" = r.id
  AND r."status" = 'CLOSED'
  AND a."status" = 'SCHEDULED'
  AND a."scheduledAt" > CURRENT_TIMESTAMP;
