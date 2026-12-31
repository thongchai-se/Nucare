import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { PrismaClient, ReferralTarget, RiskLevel, Role, SurveyInstrumentCode, SurveyQuestionType } from "@prisma/client";
import { validateTestDatabaseEnvironment } from "./test-database-env";

test("คะแนน คำตอบ และเหตุผลส่งต่อถูกเข้ารหัสในฐานข้อมูล แต่ระบบยังอ่าน กรอง และแปลงข้อมูลเดิมได้", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.FIELD_ENCRYPTION_KEYS ||= `test:${randomBytes(32).toString("base64")}`;
  t.mock.method(console, "info", () => {});

  const { prisma } = await import("../src/lib/prisma");
  const { backfillEncryptedFields } = await import("../src/lib/field-encryption-backfill");
  const { getLatestSurveyResultsForStudents, listSurveyResultsSince } = await import("../src/lib/survey-results");
  // client ตรงเห็นข้อมูลอย่างที่อยู่ในฐานข้อมูลจริง
  const raw = new PrismaClient();
  const suffix = randomUUID();
  const student = await prisma.user.create({ data: { name: "นักศึกษาทดสอบ", password: randomUUID(), role: Role.STUDENT, studentId: `ENC-${suffix}`, email: `enc-${suffix}@example.test` } });
  const survey = await prisma.survey.create({
    data: {
      title: `GHQ-28 ${suffix}`, instrumentCode: SurveyInstrumentCode.GHQ28,
      createdBy: { connect: { id: student.id } },
      questions: { create: { order: 1, prompt: "คำถาม", type: SurveyQuestionType.TEXTAREA, retainAnswer: true } },
      waves: { create: [{ label: "1", opensAt: new Date(), closesAt: new Date(Date.now() + 86_400_000) }, { label: "2", opensAt: new Date(), closesAt: new Date(Date.now() + 86_400_000) }] },
    },
    include: { questions: true, waves: true },
  });
  t.after(async () => {
    await prisma.surveyResponse.deleteMany({ where: { surveyId: survey.id } });
    await prisma.survey.deleteMany({ where: { id: survey.id } });
    await prisma.user.deleteMany({ where: { id: student.id } });
    await Promise.all([raw.$disconnect(), prisma.$disconnect()]);
  });

  const answer = { questionId: survey.questions[0].id, value: "อยากคุยกับใครสักคน", reviewSnapshot: { prompt: "คำถาม", order: 1, labels: ["ตัวเลือก"], audience: "CARE_TEAM" } };
  const response = (waveId: string, submittedAt: Date) => ({
    surveyId: survey.id, waveId, studentId: student.id, totalScore: 17, maxScore: 28, scorePercent: 61, riskLevel: RiskLevel.HIGH,
    scoredAt: submittedAt, submittedAt, scoringSnapshot: { riskAssessed: true, resultLabel: "ควรพบผู้เชี่ยวชาญ", symptomCount: 17 },
    answers: { create: [answer] },
  });
  const legacy = await raw.surveyResponse.create({ data: response(survey.waves[0].id, new Date(Date.now() - 3_600_000)) });
  const current = await prisma.surveyResponse.create({ data: response(survey.waves[1].id, new Date()) });
  const referral = await prisma.caseReferral.create({
    data: { studentId: student.id, target: ReferralTarget.COUNSELING_CENTER, reason: "เครียดเรื่องครอบครัว" },
  });

  const stored = await raw.surveyResponse.findUniqueOrThrow({ where: { id: current.id }, include: { answers: true } });
  assert.equal(stored.totalScore, null);
  assert.equal(stored.scorePercent, null);
  assert.doesNotMatch(JSON.stringify(stored), /ควรพบผู้เชี่ยวชาญ|อยากคุย|ตัวเลือก|"symptomCount":17/);
  assert.doesNotMatch((await raw.caseReferral.findUniqueOrThrow({ where: { id: referral.id } })).reason, /ครอบครัว/);

  const include = { answers: { select: { value: true, reviewSnapshot: true } } } as const;
  const expected = { totalScore: 17, scorePercent: 61, value: answer.value, labels: ["ตัวเลือก"] };
  const readBack = async (id: string) => {
    const { answers: [saved], ...row } = await prisma.surveyResponse.findUniqueOrThrow({ where: { id }, include });
    return { totalScore: row.totalScore, scorePercent: row.scorePercent, value: saved.value, labels: (saved.reviewSnapshot as { labels: string[] }).labels };
  };
  assert.deepEqual([await readBack(legacy.id), await readBack(current.id)], [expected, expected]);
  assert.equal((await prisma.caseReferral.findUniqueOrThrow({ where: { id: referral.id } })).reason, "เครียดเรื่องครอบครัว");

  /** ตัวกรองที่ใช้คะแนนและป้ายผลต้องได้ผลเท่าเดิมก่อนและหลังแปลง */
  const filtered = async () => {
    const since = new Date(Date.now() - 7_200_000);
    const latest = (await getLatestSurveyResultsForStudents([student.id])).get(student.id);
    return {
      events: (await listSurveyResultsSince(since)).filter(({ studentId }) => studentId === student.id).length,
      latestScore: latest?.totalScore, latestLabel: latest?.distressLabel,
      labelled: await prisma.surveyResponse.count({ where: { studentId: student.id, scoringSnapshot: { path: ["resultLabel"], string_contains: "" } } }),
      careTeamAnswers: await prisma.surveyAnswer.count({ where: { response: { studentId: student.id }, reviewSnapshot: { path: ["audience"], equals: "CARE_TEAM" } } }),
    };
  };
  const before = await filtered();
  assert.deepEqual(before, { events: 2, latestScore: 17, latestLabel: "ควรพบผู้เชี่ยวชาญ", labelled: 2, careTeamAnswers: 2 });

  await backfillEncryptedFields(raw, false);
  const converted = await raw.surveyResponse.findUniqueOrThrow({ where: { id: legacy.id }, include: { answers: true } });
  assert.equal(converted.totalScore, null);
  assert.doesNotMatch(JSON.stringify(converted), /ควรพบผู้เชี่ยวชาญ|อยากคุย|ตัวเลือก|"symptomCount":17/);
  assert.deepEqual(await readBack(legacy.id), expected);
  assert.deepEqual(await filtered(), before);

  // รันซ้ำต้องไม่แตะแถวที่เข้ารหัสแล้ว
  await backfillEncryptedFields(raw, false);
  assert.deepEqual(await raw.surveyResponse.findUniqueOrThrow({ where: { id: legacy.id }, include: { answers: true } }), converted);
});
