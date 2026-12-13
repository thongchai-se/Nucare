-- ใช้กับ PostgreSQL ของ CI เท่านั้น ข้อมูลทุกค่าเป็นข้อมูลจำลอง
BEGIN;
INSERT INTO "User" (id, name, password, role, "updatedAt") VALUES
  ('restore-fixture-student', 'Synthetic student', 'not-a-login-hash', 'STUDENT', now()),
  ('restore-fixture-staff', 'Synthetic recipient', 'not-a-login-hash', 'MENTAL_HEALTH', now());
INSERT INTO "Survey" (id, title, "updatedAt")
  VALUES ('restore-fixture-survey', 'Synthetic survey', now());
INSERT INTO "SurveyVersion" (id, "surveyId", version, title, "updatedAt")
  VALUES ('restore-fixture-version', 'restore-fixture-survey', 1, 'Synthetic version', now());
INSERT INTO "SurveyWave" (id, "surveyId", "versionId", label, "opensAt", "updatedAt")
  VALUES ('restore-fixture-wave', 'restore-fixture-survey', 'restore-fixture-version', 'Synthetic wave', now(), now());
INSERT INTO "SurveyResponse" (id, "surveyId", "waveId", "studentId", "versionId", "totalScore", "updatedAt")
  VALUES ('restore-fixture-response', 'restore-fixture-survey', 'restore-fixture-wave', 'restore-fixture-student',
    'restore-fixture-version', 7, now());
INSERT INTO "EmergencyCase" (id, "studentId", summary, "notifiedCount", "updatedAt")
  VALUES ('restore-fixture-sos', 'restore-fixture-student', 'Synthetic SOS', 1, now());
INSERT INTO "Alert" (id, "recipientUserId", type, title, message, "sourceType", "sourceId", "updatedAt")
  VALUES ('restore-fixture-alert', 'restore-fixture-staff', 'SOS_OPENED', 'Synthetic alert', 'Synthetic body',
    'EmergencyCase', 'restore-fixture-sos', now());
INSERT INTO "SiteMediaItem" (id, slot, title, "imagePath", "updatedAt") VALUES
  ('restore-fixture-media', 'HOME_GALLERY', 'Synthetic image', 'restore-fixture.png', now()),
  ('restore-fixture-link', 'HOME_VIDEO', 'Synthetic link', '__link__', now());
COMMIT;
