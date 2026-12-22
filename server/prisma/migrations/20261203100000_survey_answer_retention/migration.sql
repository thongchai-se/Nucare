ALTER TABLE "SurveyQuestion" ADD COLUMN "retainAnswer" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SurveyAnswer" ADD COLUMN "reviewSnapshot" JSONB;
