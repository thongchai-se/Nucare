// ข้อมูลสังเคราะห์ตามจำนวนผู้ใช้ใน TOR ข้อ 3 รันใน container ของ load-test-faculty.sh เท่านั้น
const { applyFileBackedEnvironmentVariables } = require("./dist/lib/env.js");
applyFileBackedEnvironmentVariables();
const { prisma } = require("./dist/lib/prisma.js");
const { HEALTH_DATA_CONSENT_VERSION } = require("./dist/lib/health-data-consent.js");
const bcrypt = require("bcryptjs");

const DAY = 86_400_000;
const pad = (value) => String(value).padStart(4, "0");
const range = (length) => Array.from({ length }, (_, index) => index);

async function seed() {
  if (await prisma.user.count() > 1) throw new Error("ฐานข้อมูลนี้มีผู้ใช้แล้ว ไม่เพิ่มข้อมูลทดสอบ");
  // ผู้ใช้จริงเข้าผ่าน SSO จึงใช้รอบแฮชต่ำ ไม่ให้เวลาคำนวณรหัสผ่านกลบผลที่ต้องการวัด
  const password = bcrypt.hashSync(process.env.ADMIN_SEED_PASSWORD, 4);
  const user = (id, role, extra = {}) => ({ id, name: `Load ${id}`, email: `${id}@load.test`, role, password, ...extra });
  const students = range(1000).map((i) => user(`student${pad(i)}`, "STUDENT", {
    studyYear: (i % 4) + 1, section: String((i % 5) + 1), studentId: `69900${pad(i)}0`,
  }));
  const teachers = range(80).map((i) => user(`teacher${pad(i)}`, i < 6 ? "MENTAL_HEALTH" : "ADVISOR"));
  await prisma.user.createMany({ data: [
    ...students, ...teachers,
    ...range(3).map((i) => user(`staff${pad(i)}`, "STUDENT_DEVELOPMENT")),
    ...range(2).map((i) => user(`executive${pad(i)}`, "EXECUTIVE")),
  ] });
  const advisorOf = (i) => `teacher${pad(6 + (i % 74))}`;
  await prisma.studentAdvisorAssignment.createMany({ data: students.map(({ id }, i) => ({ studentId: id, advisorId: advisorOf(i) })) });
  await prisma.healthDataConsent.createMany({ data: students.map(({ id }) => ({ studentId: id, version: HEALTH_DATA_CONSENT_VERSION, granted: true })) });

  const survey = await prisma.survey.findFirstOrThrow({ where: { instrumentCode: "GHQ28" } });
  for (const [round, daysAgo] of [[1, 300], [2, 120]]) {
    const at = new Date(Date.now() - daysAgo * DAY);
    const wave = await prisma.surveyWave.create({ data: {
      surveyId: survey.id, label: `รอบก่อน ${round}`, opensAt: at, closesAt: new Date(at.getTime() + 7 * DAY), status: "CLOSED",
    } });
    await prisma.surveyResponse.createMany({ data: students.map(({ id }, i) => {
      const totalScore = (i * 7 + round * 11) % 60;
      return {
        surveyId: survey.id, waveId: wave.id, studentId: id, totalScore, maxScore: 84, scorePercent: Math.round(totalScore / 0.84),
        riskLevel: totalScore >= 43 ? "HIGH" : totalScore >= 15 ? "MEDIUM" : "NORMAL", instrument: "GHQ28", submittedAt: at, scoredAt: at,
      };
    }) });
  }
  await prisma.caseReferral.createMany({ data: range(200).map((i) => ({
    studentId: students[i * 5].id, advisorId: advisorOf(i * 5), target: i % 2 ? "COUNSELING_CENTER" : "STUDENT_DEVELOPMENT",
    reason: "Synthetic load fixture", status: ["PENDING", "ACCEPTED", "CLOSED"][i % 3], createdAt: new Date(Date.now() - i * DAY),
  })) });
  console.log("seeded 1,000 students, 80 teachers, 3 staff, 2 executives");
}

seed().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
