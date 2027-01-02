import { Prisma, RiskLevel, SurveyInstrumentCode, SurveyStatus, SurveyWaveKind, SurveyWaveStatus } from "@prisma/client";
import { logger } from "./logger";
import { prisma } from "./prisma";
import {
  FOLLOW_UP_INSTRUMENTS, isFollowUpInstrument, REPEAT_AFTER_MS, SELF_START_INSTRUMENTS,
} from "./survey-instruments";
import { isGhq28SurveyTitle, isUrgentSurveyResult } from "./survey-scoring";
import { ensureVersionForWave } from "./survey-versioning";
import { acceptingWaveWhere } from "./survey-wave-open-notify";

type Tx = Prisma.TransactionClient;
const DAY_MS = 24 * 60 * 60 * 1000;
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
/** เปิดไว้สองสัปดาห์ คนที่ได้รับวันอาทิตย์จึงยังมีเวลาทำอย่างน้อยหนึ่งสัปดาห์ */
const WAVE_OPEN_MS = 14 * DAY_MS;

const weekLabel = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" });

/** เที่ยงคืนวันจันทร์ของสัปดาห์นั้นตามเวลาไทย */
export function bangkokWeekStart(now: Date): Date {
  const localDay = Math.floor((now.getTime() + BANGKOK_OFFSET_MS) / DAY_MS);
  // 1 ม.ค. 1970 เป็นวันพฤหัสบดี
  return new Date((localDay - ((localDay + 3) % 7)) * DAY_MS - BANGKOK_OFFSET_MS);
}

/** วันที่ทำแบบเดิมซ้ำได้ คืน null เมื่อทำได้แล้ว */
export function repeatAvailableFrom(lastSubmittedAt: Date | null | undefined, now: Date): Date | null {
  if (!lastSubmittedAt) return null;
  const from = new Date(lastSubmittedAt.getTime() + REPEAT_AFTER_MS);
  return from > now ? from : null;
}

/** แบบที่ใช้อยู่ของแต่ละเครื่องมือ ถ้ามีหลายชุดใช้ชุดแรก GHQ-28 ที่สร้างก่อนมีรหัสเครื่องมือดูจากชื่อ */
export async function findInstrumentSurveys(db: Tx, codes: readonly SurveyInstrumentCode[]) {
  const surveys = await db.survey.findMany({
    where: {
      status: SurveyStatus.PUBLISHED,
      OR: [
        { instrumentCode: { in: [...codes] } },
        ...(codes.includes(SurveyInstrumentCode.GHQ28) ? [{ title: { contains: "GHQ-28" } }] : []),
      ],
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, title: true, instrumentCode: true, _count: { select: { questions: true } } },
  });
  const byCode = new Map<SurveyInstrumentCode, (typeof surveys)[number]>();
  for (const survey of surveys) {
    const code = isGhq28SurveyTitle(survey.title) ? SurveyInstrumentCode.GHQ28 : survey.instrumentCode;
    if (!byCode.has(code) && survey._count.questions > 0) byCode.set(code, survey);
  }
  return byCode;
}

/** รอบรายบุคคลของสัปดาห์นี้ สร้างเมื่อมีคนแรกต้องใช้ ล็อกต่อแบบเพื่อไม่ให้สร้างซ้อน */
async function openFollowUpWave(tx: Tx, surveyId: string, now: Date): Promise<string> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`survey-follow-up:${surveyId}`}))::text`;
  const weekStart = bangkokWeekStart(now);
  const current = await tx.surveyWave.findFirst({
    where: { surveyId, kind: SurveyWaveKind.FOLLOW_UP, weekStart, ...acceptingWaveWhere(now) }, select: { id: true },
  });
  if (current) return current.id;
  const version = await ensureVersionForWave(surveyId, null, tx);
  const created = await tx.surveyWave.create({
    data: {
      surveyId, versionId: version.id, kind: SurveyWaveKind.FOLLOW_UP, status: SurveyWaveStatus.OPEN,
      label: `รายบุคคล สัปดาห์ ${weekLabel.format(weekStart)}`,
      weekStart, opensAt: weekStart, closesAt: new Date(weekStart.getTime() + WAVE_OPEN_MS),
    },
    select: { id: true },
  });
  return created.id;
}

/** มอบแบบมาตรฐานตามรหัสเครื่องมือ ใช้เมื่อนักศึกษาเริ่มเอง */
export async function assignInstruments(
  tx: Tx,
  input: { studentId: string; instruments: readonly SurveyInstrumentCode[]; now: Date },
): Promise<string[]> {
  if (!input.instruments.length) return [];
  const surveys = await findInstrumentSurveys(tx, input.instruments);
  const surveyIds = input.instruments.flatMap((code) => {
    const survey = surveys.get(code);
    if (!survey) logger.error("survey-follow-up.instrument_missing", { instrument: code });
    return survey ? [survey.id] : [];
  });
  return assignSurveys(tx, { studentId: input.studentId, surveyIds, now: input.now });
}

/**
 * มอบแบบประเมินให้นักศึกษาหนึ่งคนในรอบรายบุคคล
 * ข้ามแบบที่ยังค้างทำอยู่หรือเพิ่งทำภายในหนึ่งสัปดาห์
 */
export async function assignSurveys(
  tx: Tx, input: { studentId: string; surveyIds: readonly string[]; now: Date },
): Promise<string[]> {
  const waveIds: string[] = [];
  for (const surveyId of input.surveyIds) {
    const [pending, recent] = await Promise.all([
      tx.surveyAssignment.findFirst({
        where: { studentId: input.studentId, completedAt: null, wave: { surveyId, ...acceptingWaveWhere(input.now) } },
        select: { waveId: true },
      }),
      tx.surveyResponse.findFirst({
        where: { studentId: input.studentId, surveyId, submittedAt: { gt: new Date(input.now.getTime() - REPEAT_AFTER_MS) } },
        select: { id: true },
      }),
    ]);
    if (pending) {
      waveIds.push(pending.waveId);
      continue;
    }
    if (recent) continue;
    const waveId = await openFollowUpWave(tx, surveyId, input.now);
    await tx.surveyAssignment.createMany({
      data: { waveId, studentId: input.studentId, eligibleAt: input.now }, skipDuplicates: true,
    });
    waveIds.push(waveId);
  }
  return waveIds;
}

/** มอบ GHQ-28 ให้คนที่ถึงรอบพร้อมกัน ข้ามคนที่ยังมี GHQ-28 ค้างทำอยู่ คืนจำนวนคนที่ได้รับ */
export async function assignDueGhq28(
  tx: Tx, input: { isDue: (studentId: string, lastSubmittedAt: Date) => boolean; now: Date },
): Promise<number> {
  const survey = (await findInstrumentSurveys(tx, [SurveyInstrumentCode.GHQ28])).get(SurveyInstrumentCode.GHQ28);
  if (!survey) return 0;
  const [latest, pending] = await Promise.all([
    tx.surveyResponse.groupBy({ by: ["studentId"], where: { surveyId: survey.id }, _max: { submittedAt: true } }),
    tx.surveyAssignment.findMany({
      where: { completedAt: null, wave: { surveyId: survey.id, ...acceptingWaveWhere(input.now) } }, select: { studentId: true },
    }),
  ]);
  const waiting = new Set(pending.map(({ studentId }) => studentId));
  const due = latest.flatMap(({ studentId, _max }) =>
    _max.submittedAt && !waiting.has(studentId) && input.isDue(studentId, _max.submittedAt) ? [studentId] : []);
  if (!due.length) return 0;
  const waveId = await openFollowUpWave(tx, survey.id, input.now);
  const { count } = await tx.surveyAssignment.createMany({
    data: due.map((studentId) => ({ waveId, studentId, eligibleAt: input.now })), skipDuplicates: true,
  });
  return count;
}

export type NextAssessment = { id: string; waveId: string; title: string; questionCount: number; remaining: number };

/** ลำดับที่ให้ทำ แบบมาตรฐานก่อนตามลำดับเดิม แล้วจึงแบบที่คณะโยงเพิ่ม */
export const followUpOrder = (code: SurveyInstrumentCode): number => {
  const index = (FOLLOW_UP_INSTRUMENTS as readonly SurveyInstrumentCode[]).indexOf(code);
  return index < 0 ? FOLLOW_UP_INSTRUMENTS.length : index;
};

/** แบบต่อเนื่องที่ยังค้างของนักศึกษา เรียงตามลำดับที่ควรทำ ไม่นับ GHQ-28 ที่ส่งตามรอบของกลุ่ม */
export async function findNextAssessment(db: Tx, studentId: string, now: Date): Promise<NextAssessment | null> {
  const rows = await db.surveyAssignment.findMany({
    where: {
      studentId, completedAt: null,
      wave: {
        kind: SurveyWaveKind.FOLLOW_UP, ...acceptingWaveWhere(now),
        survey: { OR: [
          { instrumentCode: { in: [...FOLLOW_UP_INSTRUMENTS] } },
          { incomingLinks: { some: {} } },
        ] },
      },
    },
    select: {
      waveId: true,
      wave: { select: { survey: { select: { id: true, title: true, instrumentCode: true, _count: { select: { questions: true } } } } } },
    },
  });
  const [first] = [...rows].sort((left, right) =>
    followUpOrder(left.wave.survey.instrumentCode) - followUpOrder(right.wave.survey.instrumentCode));
  if (!first) return null;
  const { id, title, _count } = first.wave.survey;
  return { id, waveId: first.waveId, title, questionCount: _count.questions, remaining: rows.length };
}

/**
 * ระดับสูงสุดที่ทีมได้รับแจ้งแล้วจากผลในสัปดาห์นี้
 * ผลต่อเนื่องแจ้งซ้ำเฉพาะเมื่อระดับสูงขึ้น เพื่อไม่ให้นักศึกษาคนเดียวขึ้นหลายแจ้งเตือน
 */
export async function shouldAlertFollowUp(tx: Tx, input: {
  studentId: string;
  instrumentCode: SurveyInstrumentCode;
  riskLevel: RiskLevel;
  urgent: boolean;
  now: Date;
}): Promise<boolean> {
  if (!isFollowUpInstrument(input.instrumentCode)) return true;
  // 2Q เป็นคำถามนำเข้าสู่ 9Q จึงรอผล 9Q
  if (input.riskLevel === RiskLevel.NORMAL || input.instrumentCode === SurveyInstrumentCode.Q2) return false;
  if (input.instrumentCode === SurveyInstrumentCode.Q8 && input.urgent) return true;
  const earlier = await tx.surveyResponse.findMany({
    where: {
      studentId: input.studentId,
      submittedAt: { gt: new Date(input.now.getTime() - REPEAT_AFTER_MS), lt: input.now },
      riskLevel: { not: RiskLevel.NORMAL },
      survey: { instrumentCode: { notIn: [SurveyInstrumentCode.Q2, SurveyInstrumentCode.CUSTOM] } },
    },
    select: { riskLevel: true, scoringSnapshot: true },
  });
  const told = earlier.some(({ riskLevel }) => riskLevel === RiskLevel.HIGH) ? RiskLevel.HIGH
    : earlier.length ? RiskLevel.MEDIUM : null;
  if (input.urgent && !earlier.some(({ scoringSnapshot }) => isUrgentSurveyResult(scoringSnapshot))) return true;
  return told === null || (input.riskLevel === RiskLevel.HIGH && told !== RiskLevel.HIGH);
}

export type SelfAssessment = {
  instrument: SurveyInstrumentCode;
  title: string;
  questionCount: number;
  /** ทำซ้ำได้ตั้งแต่เวลานี้ null คือทำได้เลย */
  availableFrom: string | null;
};

/** แบบที่นักศึกษาเริ่มเองได้ ไม่รวมแบบที่รออยู่ในรายการแล้ว */
export async function listSelfAssessments(studentId: string, pendingSurveyIds: ReadonlySet<string>, now: Date): Promise<SelfAssessment[]> {
  const surveys = await findInstrumentSurveys(prisma, SELF_START_INSTRUMENTS);
  const ids = [...surveys.values()].map(({ id }) => id);
  const latest = ids.length ? await prisma.surveyResponse.groupBy({
    by: ["surveyId"], where: { studentId, surveyId: { in: ids } }, _max: { submittedAt: true },
  }) : [];
  const lastBySurvey = new Map(latest.map((row) => [row.surveyId, row._max.submittedAt]));
  return SELF_START_INSTRUMENTS.flatMap((instrument) => {
    const survey = surveys.get(instrument);
    if (!survey || pendingSurveyIds.has(survey.id)) return [];
    return [{
      instrument, title: survey.title, questionCount: survey._count.questions,
      availableFrom: repeatAvailableFrom(lastBySurvey.get(survey.id), now)?.toISOString() ?? null,
    }];
  });
}
