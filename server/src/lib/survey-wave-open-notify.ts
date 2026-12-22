import { AlertPriority, AlertType, SurveyWaveStatus } from "@prisma/client";
import { resolveEmailProviderKind, sendAppEmail } from "./email";
import { logger } from "./logger";
import { chunkList } from "./notify-batch";
import { prisma } from "./prisma";
import { getPrimaryClientOrigin } from "./request-origin";

const WAVE_ALERT_SOURCE = "SurveyWave";
const EMAIL_BATCH = 8;

/**
 * กรองนิสิตจาก assignment ของคลื่นที่ยังไม่ทำแบบประเมิน
 * — แจ้งเฉพาะคนค้างทำที่ยังไม่เคยได้รับแจ้งของรอบนี้
 */
export function pickIncompleteWaveAssignees<
  T extends { completedAt: Date | string | null; student: { id: string } | null },
>(rows: ReadonlyArray<T>, notifiedIds: ReadonlySet<string> = new Set()): Array<NonNullable<T["student"]>> {
  const seen = new Set<string>();
  const students: Array<NonNullable<T["student"]>> = [];

  for (const row of rows) {
    if (row.completedAt) {
      continue;
    }
    const student = row.student;
    if (!student?.id || seen.has(student.id) || notifiedIds.has(student.id)) {
      continue;
    }
    seen.add(student.id);
    students.push(student);
  }

  return students;
}

/** สร้างหัวข้อ/ข้อความแจ้งเตือนเมื่อเปิดคลื่นแบบประเมิน */
export function buildWaveOpenAlertCopy(input: {
  surveyTitle: string;
  waveLabel: string;
}): { title: string; message: string } {
  return {
    title: "มีแบบประเมินเปิดให้ทำแล้ว",
    message: `รอบ "${input.waveLabel}" ของแบบประเมิน "${input.surveyTitle}" เปิดแล้ว — กรุณาเข้าสู่ระบบเพื่อทำแบบประเมิน`,
  };
}

/** เงื่อนไขรอบที่นักศึกษาเข้าทำได้ตอนนี้ รอบที่ตั้งเวลาเปิดในอนาคตยังไม่นับ */
export function acceptingWaveWhere(now: Date) {
  return {
    status: SurveyWaveStatus.OPEN,
    opensAt: { lte: now },
    OR: [{ closesAt: null }, { closesAt: { gt: now } }],
  };
}

export type WaveNotifyResult = { notifiedCount: number; emailedCount: number };

/** ส่งอีเมลเปิดรอบเมื่อระบบมีผู้ให้บริการที่ส่งออกจริง (โหมด console ไม่ส่ง) เว้นแต่คณะปิดไว้ด้วย EMAIL_NOTIFY_ON_WAVE_OPEN=false */
export function shouldEmailOnWaveOpen(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.EMAIL_NOTIFY_ON_WAVE_OPEN?.trim().toLowerCase() !== "false" && ["smtp", "http"].includes(resolveEmailProviderKind(env));
}

/** ทยอยส่งเป็นชุดเล็กเพื่อไม่ให้เซิร์ฟเวอร์อีเมลของมหาวิทยาลัยปฏิเสธ และบันทึกเฉพาะจำนวน */
async function emailWaveStudents(
  students: ReadonlyArray<{ email: string | null; name: string }>,
  wave: { surveyTitle: string; waveLabel: string },
): Promise<void> {
  if (!students.length) return;
  const clientOrigin = getPrimaryClientOrigin();
  let sent = 0;
  for (const batch of chunkList([...students], EMAIL_BATCH)) {
    const results = await Promise.allSettled(batch.map((student) => sendAppEmail({
      to: student.email!,
      subject: `NuCare: แบบประเมิน "${wave.surveyTitle}" เปิดแล้ว`,
      text: `เรียน ${student.name}\n\nรอบ "${wave.waveLabel}" ของแบบประเมิน "${wave.surveyTitle}" เปิดให้ทำแล้ว\nเข้าสู่ระบบ: ${clientOrigin}/student/assessment`,
    })));
    sent += results.filter((item) => item.status === "fulfilled" && item.value.ok).length;
  }
  logger.info("survey-wave.email_done", { sent, unsent: students.length - sent });
}

/**
 * แจ้งนักศึกษาที่ยังไม่ทำรอบที่เปิดอยู่ เรียกซ้ำได้โดยไม่แจ้งคนเดิมซ้ำ
 * ล็อกต่อรอบเพื่อไม่ให้คำขอกับงานตามเวลาแจ้งซ้อนกัน และไม่ throw เพราะรอบเปิดไปแล้ว งานตามเวลาจะลองใหม่เอง
 */
export async function notifyOpenWaveStudents(input: {
  waveId: string;
  actorUserId?: string | null;
  now?: Date;
  /** ใช้เมื่อเจ้าหน้าที่เปิดรอบที่เคยปิดแล้วอีกครั้ง */
  notifyAgain?: boolean;
}): Promise<WaveNotifyResult> {
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`survey-wave-notify:${input.waveId}`}))`;
      const wave = await tx.surveyWave.findFirst({
        where: { id: input.waveId, ...acceptingWaveWhere(input.now ?? new Date()) },
        select: {
          label: true,
          survey: { select: { title: true } },
          assignments: {
            where: { completedAt: null, student: { isActive: true } },
            select: { completedAt: true, student: { select: { id: true, email: true, name: true } } },
          },
        },
      });
      if (!wave) return null;

      const notified = input.notifyAgain ? [] : await tx.alert.findMany({
        where: { sourceType: WAVE_ALERT_SOURCE, sourceId: input.waveId },
        select: { recipientUserId: true },
      });
      const students = pickIncompleteWaveAssignees(
        wave.assignments,
        new Set(notified.map(({ recipientUserId }) => recipientUserId))
      );
      if (students.length > 0) {
        const copy = buildWaveOpenAlertCopy({ surveyTitle: wave.survey.title, waveLabel: wave.label });
        await tx.alert.createMany({
          data: students.map((student) => ({
            ...copy,
            recipientUserId: student.id,
            actorUserId: input.actorUserId ?? null,
            studentId: student.id,
            type: AlertType.ADVISOR_FOLLOW_UP,
            priority: AlertPriority.MEDIUM,
            sourceType: WAVE_ALERT_SOURCE,
            sourceId: input.waveId,
          })),
        });
      }
      return { students, surveyTitle: wave.survey.title, waveLabel: wave.label };
    });
    if (!result) return { notifiedCount: 0, emailedCount: 0 };

    const recipients = shouldEmailOnWaveOpen() ? result.students.filter(({ email }) => Boolean(email)) : [];
    // ส่งเบื้องหลัง ทั้งคณะหลายร้อยฉบับใช้เวลาหลายนาที เจ้าหน้าที่ไม่ต้องรอ
    void emailWaveStudents(recipients, result).catch(() => logger.error("survey-wave.email_failed", { waveId: input.waveId }));
    return { notifiedCount: result.students.length, emailedCount: recipients.length };
  } catch (error) {
    logger.error("survey-wave.notify_failed", { waveId: input.waveId, err: error });
    return { notifiedCount: 0, emailedCount: 0 };
  }
}
