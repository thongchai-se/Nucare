CREATE TYPE "SurveyLinkCondition" AS ENUM ('ALWAYS', 'SCORE', 'SYMPTOMS', 'RISK');

CREATE TABLE "SurveyLink" (
    "id" TEXT NOT NULL,
    "fromSurveyId" TEXT NOT NULL,
    "toSurveyId" TEXT NOT NULL,
    "condition" "SurveyLinkCondition" NOT NULL,
    "minValue" INTEGER,
    "maxValue" INTEGER,
    "minRiskLevel" "RiskLevel",
    "orUrgent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SurveyLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SurveyLink_fromSurveyId_toSurveyId_key" ON "SurveyLink"("fromSurveyId", "toSurveyId");
CREATE INDEX "SurveyLink_toSurveyId_idx" ON "SurveyLink"("toSurveyId");

ALTER TABLE "SurveyLink" ADD CONSTRAINT "SurveyLink_fromSurveyId_fkey" FOREIGN KEY ("fromSurveyId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SurveyLink" ADD CONSTRAINT "SurveyLink_toSurveyId_fkey" FOREIGN KEY ("toSurveyId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ย้ายเส้นโยงที่เคยเขียนไว้ในโค้ดมาเป็นข้อมูล ผลลัพธ์เท่าเดิม (TOR 6.3.1.1 และ 6.3.1.4)
WITH coded AS (
    SELECT s."id", s."status", s."createdAt",
           CASE WHEN s."title" ~* 'GHQ[[:space:]]*-?[[:space:]]*28' OR s."title" LIKE '%แบบทดสอบสุขภาพทั่วไป%' THEN 'GHQ28' ELSE s."instrumentCode"::text END AS code,
           EXISTS (SELECT 1 FROM "SurveyQuestion" q WHERE q."surveyId" = s."id") AS ready
    FROM "Survey" s
), target AS (
    SELECT DISTINCT ON (code) code, "id"
    FROM coded
    WHERE status = 'PUBLISHED' AND ready AND code IN ('ST5', 'Q2', 'Q9', 'Q8')
    ORDER BY code, "createdAt"
), rule (from_code, to_code, condition, min_value, or_urgent) AS (
    VALUES ('GHQ28', 'ST5', 'SYMPTOMS', 6, true),
           ('GHQ28', 'Q2', 'SYMPTOMS', 6, true),
           ('Q2', 'Q9', 'SCORE', 1, false),
           ('Q9', 'Q8', 'SCORE', 7, true)
)
INSERT INTO "SurveyLink" ("id", "fromSurveyId", "toSurveyId", "condition", "minValue", "orUrgent", "updatedAt")
SELECT 'link_' || md5(source."id" || ':' || target."id"), source."id", target."id",
       rule.condition::"SurveyLinkCondition", rule.min_value, rule.or_urgent, CURRENT_TIMESTAMP
FROM rule
JOIN coded source ON source.code = rule.from_code
JOIN target ON target.code = rule.to_code;
