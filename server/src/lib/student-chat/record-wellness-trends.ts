import { type Prisma, WellnessTrendSignalCode as DbSignalCode } from "@prisma/client";
import {
  detectWellnessTrendSignals,
  type WellnessTrendSignalCode,
} from "./wellness-signals";

export const WELLNESS_TREND_SOURCE_STUDENT_CHAT = "STUDENT_CHAT";

type RecordResult = {
  recordedCodes: WellnessTrendSignalCode[];
};

const toDbCode = (code: WellnessTrendSignalCode): DbSignalCode => code as DbSignalCode;

/**
 * บันทึกเฉพาะรหัสแนวโน้มจากข้อความแชท (ไม่เก็บเนื้อหา) และอัปเดตสรุปจำนวนครั้ง
 */
export const recordWellnessTrendsFromChatMessage = async (
  tx: Pick<Prisma.TransactionClient, "studentWellnessTrendHit" | "studentWellnessTrendSummary">,
  studentId: string,
  messageContent: string,
  assessedCodes?: readonly WellnessTrendSignalCode[],
): Promise<RecordResult> => {
  const codes = assessedCodes === undefined ? detectWellnessTrendSignals(messageContent) : [...new Set(assessedCodes)];
  if (codes.length === 0) {
    return { recordedCodes: [] };
  }

  const now = new Date();

  await Promise.all(
    codes.flatMap((code) => {
      const dbCode = toDbCode(code);
      return [
        tx.studentWellnessTrendHit.create({
          data: {
            studentId,
            signalCode: dbCode,
            source: WELLNESS_TREND_SOURCE_STUDENT_CHAT,
            detectedAt: now,
          },
        }),
        tx.studentWellnessTrendSummary.upsert({
          where: {
            studentId_signalCode: {
              studentId,
              signalCode: dbCode,
            },
          },
          create: {
            studentId,
            signalCode: dbCode,
            occurrenceCount: 1,
            firstDetectedAt: now,
            lastDetectedAt: now,
          },
          update: {
            occurrenceCount: { increment: 1 },
            lastDetectedAt: now,
            // พบใหม่หลังบันทึกผลแล้ว ต้องขึ้นป้ายอีกครั้ง
            resolvedAt: null,
          },
        }),
      ];
    })
  );

  return { recordedCodes: codes };
};
