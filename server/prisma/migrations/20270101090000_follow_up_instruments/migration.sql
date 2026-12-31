-- แบบประเมินต่อเนื่อง ST-5, 2Q, 9Q, 8Q และรอบรายบุคคล
ALTER TYPE "SurveyInstrumentCode" ADD VALUE 'ST5';
ALTER TYPE "SurveyInstrumentCode" ADD VALUE 'Q2';
ALTER TYPE "SurveyInstrumentCode" ADD VALUE 'Q9';
ALTER TYPE "SurveyInstrumentCode" ADD VALUE 'Q8';

CREATE TYPE "SurveyWaveKind" AS ENUM ('ROUND', 'FOLLOW_UP');
ALTER TABLE "SurveyWave" ADD COLUMN "kind" "SurveyWaveKind" NOT NULL DEFAULT 'ROUND';
CREATE INDEX "SurveyWave_surveyId_kind_weekStart_idx" ON "SurveyWave"("surveyId", "kind", "weekStart");

ALTER TABLE "SiteSettings" ADD COLUMN "groupRoundsEnabled" BOOLEAN NOT NULL DEFAULT false;
