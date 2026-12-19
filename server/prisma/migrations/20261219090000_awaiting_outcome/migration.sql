-- เรียงนัดรอบันทึกผลก่อนจำกัดจำนวนรายการของผู้ดูแล
ALTER TYPE "ConsultationRequestStatus" ADD VALUE 'AWAITING_OUTCOME' BEFORE 'PENDING';
ALTER TYPE "MentalHealthAppointmentStatus" ADD VALUE 'AWAITING_OUTCOME' BEFORE 'SCHEDULED';
