-- เก็บประวัติข้อเสนอเดิม และปิดข้อเสนอที่ยังรอตอบเมื่อเปลี่ยนมาใช้การนัดโดยตรง
UPDATE "ConsultationScheduleOffer" SET "status" = 'CANCELLED', "updatedAt" = CURRENT_TIMESTAMP WHERE "status" = 'PENDING';
UPDATE "MentalHealthScheduleOffer" SET "status" = 'CANCELLED', "updatedAt" = CURRENT_TIMESTAMP WHERE "status" = 'PENDING';
