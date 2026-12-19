-- ตรวจความสัมพันธ์หลักหลัง restore โดยรายงานเฉพาะผลรวม
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL
  ) OR NOT EXISTS (
    SELECT 1 FROM "_prisma_migrations" WHERE finished_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Restore has no applied migrations or has an unfinished migration';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "SurveyResponse" r
    JOIN "SurveyWave" w ON w.id = r."waveId"
    LEFT JOIN "SurveyVersion" v ON v.id = r."versionId"
    WHERE w."surveyId" <> r."surveyId" OR v."surveyId" <> r."surveyId"
  ) THEN
    RAISE EXCEPTION 'Restored survey response has inconsistent ownership of wave or version';
  END IF;
END $$;

\if :expect_fixtures
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "SurveyResponse" r
    JOIN "SurveyWave" w ON w.id = r."waveId" AND w."versionId" = r."versionId"
    JOIN "SurveyVersion" v ON v.id = r."versionId"
    JOIN "User" u ON u.id = r."studentId"
    WHERE r.id = 'restore-fixture-response' AND v.version = 1
      AND u.role = 'STUDENT' AND r."totalScore" = 7
  ) OR NOT EXISTS (
    SELECT 1 FROM "EmergencyCase" e
    JOIN "Alert" a ON a."sourceId" = e.id AND a.type = 'SOS_OPENED'
    JOIN "User" u ON u.id = a."recipientUserId"
    WHERE e.id = 'restore-fixture-sos' AND e."notifiedCount" = 1
      AND u.role = 'MENTAL_HEALTH'
  ) THEN
    RAISE EXCEPTION 'Expected survey and SOS restore fixtures were not preserved';
  END IF;
END $$;
\endif

SELECT
  (SELECT count(*) FROM "User") AS accounts,
  (SELECT count(*) FROM "SurveyVersion") AS survey_versions,
  (SELECT count(*) FROM "SurveyResponse") AS survey_responses,
  (SELECT count(*) FROM "EmergencyCase") AS emergency_cases,
  (SELECT count(*) FROM "Alert") AS alerts,
  (SELECT count(*) FROM "AuditLog") AS audit_records,
  (SELECT count(*) FROM "SiteMediaItem") AS media_metadata;
