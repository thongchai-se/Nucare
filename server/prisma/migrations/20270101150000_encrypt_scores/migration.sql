-- คะแนนที่เข้ารหัสเก็บเป็นข้อความในคอลัมน์คู่ แถวเดิมยังอ่านจากคอลัมน์เดิมได้จนกว่าจะรัน fields:encrypt
ALTER TABLE "SurveyResponse" ADD COLUMN "totalScoreEnc" TEXT, ADD COLUMN "scorePercentEnc" TEXT;
ALTER TABLE "StudentAssessment" ADD COLUMN "totalScoreEnc" TEXT;
ALTER TABLE "AssessmentAnswer" ADD COLUMN "scoreEnc" TEXT;

-- เหตุผลส่งต่อจะเข้ารหัสและใช้กรองไม่ได้ คำขอเลือกผู้เชี่ยวชาญรุ่นเดิมจึงต้องระบุที่มาให้ครบก่อน
UPDATE "CaseReferral" SET "sourceType" = 'StudentCounselingRequest'
WHERE "sourceType" IS NULL AND "advisorId" IS NULL AND "target" = 'COUNSELING_CENTER'
  AND "reason" IN ('นักศึกษาขอปรึกษาผู้เชี่ยวชาญ', 'นิสิตขอปรึกษาผู้เชี่ยวชาญ');
