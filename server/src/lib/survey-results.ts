import { RiskLevel, SurveyInstrumentCode, type Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { selectGroupResult, toScreeningEvents } from "./survey-instruments";
import {
  calculateSurveyMaxScore,
  calculateSurveyResponseScore,
  getGhq28DistressLevel,
  getGhq28RiskLevel,
  ghq28SymptomScore,
  getSurveyInstrumentLabel,
  getSurveyRiskLevel,
  hasSurveyRiskResult,
  riskAssessedResponseWhere,
  Ghq28DistressLevel,
  isGhq28SurveyTitle,
  isUrgentSurveyResult,
  needsLegacySurveyScore,
  noStoredScoreWhere,
  readSurveyResultLabel,
  type SurveyQuestionForScore,
} from "./survey-scoring";

/** GHQ-28 ที่สร้างก่อนมีรหัสเครื่องมือดูจากชื่อ */
const instrumentOf = ({ title, instrumentCode }: { title: string; instrumentCode: SurveyInstrumentCode }): SurveyInstrumentCode =>
  isGhq28SurveyTitle(title) ? SurveyInstrumentCode.GHQ28 : instrumentCode;

export type LatestSurveyResult = {
  assessedAt: Date;
  instrument: string;
  isGhq28: boolean;
  maxScore: number;
  riskLevel: RiskLevel;
  /** มีคำตอบที่ต้องติดต่อโดยเร็ว */
  urgent: boolean;
  totalScore: number | null;
  /** ผล GHQ-28 ครั้งล่าสุด แม้ผลที่ใช้จัดกลุ่มมาจากแบบที่ทำต่อ */
  ghq28: { totalScore: number; /** เต็ม 28 ว่างเมื่อผลเก่ามีแต่คะแนนรวม */ symptomScore: number | null; riskLevel: RiskLevel } | null;
  /** คะแนนที่แสดงให้บุคลากร GHQ-28 ใช้แบบเต็ม 28 */
  shownScore: number | null;
  distressLevel: Ghq28DistressLevel | null;
  distressLabel: string | null;
  waveId?: string;
  waveLabel?: string;
};

/**
 * ดึงผลที่ใช้จัดกลุ่มของนักศึกษาแต่ละคน คือผลล่าสุด โดยผลของแบบที่ทำต่อยกระดับได้
 * ดึงผลเดียวต่อคน ไม่ขึ้นกับว่ารอบไหนเปิดหรือปิดอยู่ ทุกบทบาทใช้ฟังก์ชันนี้จึงเห็นระดับตรงกัน
 * ข้ามคำตอบของแบบสอบถามที่ไม่มีคะแนน เพื่อไม่ให้ทับผลคัดกรองจริงหรือขึ้นเป็นปกติ
 * ใช้คะแนนใน response เป็นหลัก — โหลด answers เฉพาะแถวที่ยังไม่มีคะแนน
 */
export const getLatestSurveyResultsForStudents = async (
  studentIds: string[],
  db: Prisma.TransactionClient = prisma,
): Promise<Map<string, LatestSurveyResult>> => {
  const uniqueStudentIds = [...new Set(studentIds.filter(Boolean))];
  if (uniqueStudentIds.length === 0) {
    return new Map();
  }

  const latestPerSurvey = await db.surveyResponse.findMany({
    where: {
      studentId: { in: uniqueStudentIds },
      ...riskAssessedResponseWhere,
      NOT: { scoredAt: { not: null }, ...noStoredScoreWhere, riskLevel: RiskLevel.NORMAL },
    },
    orderBy: [{ studentId: "asc" }, { submittedAt: "desc" }],
    distinct: ["studentId", "surveyId"],
    select: {
      id: true,
      studentId: true,
      submittedAt: true,
      totalScore: true,
      maxScore: true,
      scoredAt: true,
      riskLevel: true,
      instrument: true,
      scoringSnapshot: true,
      waveId: true,
      surveyId: true,
      wave: { select: { id: true, label: true, kind: true } },
      survey: {
        select: {
          title: true,
          instrumentCode: true,
        },
      },
    },
  });
  const rowsByStudent = new Map<string, typeof latestPerSurvey>();
  for (const row of latestPerSurvey) {
    const list = rowsByStudent.get(row.studentId);
    if (list) list.push(row);
    else rowsByStudent.set(row.studentId, [row]);
  }
  const responses = [...rowsByStudent.values()].flatMap((rows) =>
    selectGroupResult(rows.map((row) => ({ ...row, instrumentCode: instrumentOf(row.survey), waveKind: row.wave?.kind }))) ?? []);
  const storedGhq28Of = (studentId: string): LatestSurveyResult["ghq28"] => {
    for (const row of rowsByStudent.get(studentId) ?? []) {
      if (row.totalScore === null || needsLegacySurveyScore(row)) continue;
      if (row.instrument === "GHQ-28" || isGhq28SurveyTitle(row.survey.title)) return { totalScore: row.totalScore, symptomScore: ghq28SymptomScore(row), riskLevel: row.riskLevel };
    }
    return null;
  };

  const needsRescoreIds = responses
    .filter(needsLegacySurveyScore)
    .map((response) => response.id);

  const answersByResponseId = new Map<
    string,
    Array<{ questionId: string; value: unknown }>
  >();
  const questionsBySurveyId = new Map<string, SurveyQuestionForScore[]>();

  if (needsRescoreIds.length > 0) {
    const answerRows = await db.surveyAnswer.findMany({
      where: { responseId: { in: needsRescoreIds } },
      select: { responseId: true, questionId: true, value: true },
    });
    for (const row of answerRows) {
      const list = answersByResponseId.get(row.responseId) ?? [];
      list.push({ questionId: row.questionId, value: row.value });
      answersByResponseId.set(row.responseId, list);
    }

    const surveys = await db.survey.findMany({
      where: { id: { in: [...new Set(responses.filter(needsLegacySurveyScore).map(({ surveyId }) => surveyId))] } },
      select: {
        id: true,
        questions: { orderBy: { order: "asc" } },
      },
    });
    for (const survey of surveys) {
      questionsBySurveyId.set(survey.id, survey.questions);
    }
  }

  const results = new Map<string, LatestSurveyResult>();

  for (const response of responses) {
    const surveyTitle = response.survey.title;
    const questions = questionsBySurveyId.get(response.surveyId) ?? [];
    const maxScoreFromQuestions =
      questions.length > 0 ? calculateSurveyMaxScore(questions, surveyTitle) : 0;
    const instrument = getSurveyInstrumentLabel(surveyTitle);
    const needsRescore = needsLegacySurveyScore(response);
    const responseMaxScore = needsRescore && response.maxScore <= 0 ? maxScoreFromQuestions : response.maxScore;

    let totalScore = response.totalScore;
    if (needsRescore) {
      const answers = answersByResponseId.get(response.id) ?? [];
      totalScore = calculateSurveyResponseScore(questions, answers, surveyTitle);
    }

    const computedRiskLevel = isGhq28SurveyTitle(surveyTitle)
      ? getGhq28RiskLevel(totalScore)
      : getSurveyRiskLevel(surveyTitle, totalScore, responseMaxScore);

    const riskLevel = needsRescore ? computedRiskLevel : response.riskLevel;
    if (!hasSurveyRiskResult({ totalScore, riskLevel, riskAssessed: true })) continue;

    const resultLabel = readSurveyResultLabel(response.scoringSnapshot);
    const isGhq28 = response.instrument === "GHQ-28" || isGhq28SurveyTitle(surveyTitle);
    const symptomScore = ghq28SymptomScore({ ...response, totalScore });
    const distress = !resultLabel && isGhq28
      ? getGhq28DistressLevel(totalScore, riskLevel)
      : null;

    results.set(response.studentId, {
      assessedAt: response.submittedAt,
      instrument: response.instrument ?? instrument,
      isGhq28,
      maxScore: responseMaxScore,
      riskLevel,
      urgent: isUrgentSurveyResult(response.scoringSnapshot),
      totalScore,
      ghq28: !isGhq28 ? storedGhq28Of(response.studentId) : totalScore === null ? null : { totalScore, symptomScore, riskLevel },
      shownScore: (isGhq28 ? symptomScore : null) ?? totalScore,
      distressLevel: distress?.level ?? null,
      distressLabel: resultLabel ?? distress?.labelTh ?? null,
      waveId: response.waveId,
      waveLabel: response.wave?.label,
    });
  }

  return results;
};

/** ผลคัดกรองทุกครั้งตั้งแต่วันที่กำหนด คนที่ทำหลายรอบนับครบทุกรอบ แบบที่ทำต่อกันนับเป็นครั้งเดียว กราฟเดือนก่อนจึงไม่ลดลงเมื่อเปิดรอบใหม่ */
export const listSurveyResultsSince = async (since: Date, until?: Date) => {
  const rows = await prisma.surveyResponse.findMany({
    where: {
      submittedAt: { gte: since, ...(until ? { lt: until } : {}) },
      AND: [riskAssessedResponseWhere, { OR: [{ NOT: noStoredScoreWhere }, { riskLevel: { not: RiskLevel.NORMAL } }] }],
    },
    select: { studentId: true, submittedAt: true, riskLevel: true, surveyId: true, survey: { select: { title: true, instrumentCode: true } }, wave: { select: { kind: true } } },
  });
  return toScreeningEvents(rows.map(({ survey, wave, ...row }) => ({ ...row, instrumentCode: instrumentOf(survey), waveKind: wave?.kind })));
};
