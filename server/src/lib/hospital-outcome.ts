import { ReferralStatus, ReferralTarget, type Prisma } from "@prisma/client";
import { followUpDueFrom } from "./case-follow-up";
import { prisma } from "./prisma";

/** ข้อความใน closedReason ระหว่างรอผลจากโรงพยาบาล */
export const HOSPITAL_PENDING_LABEL = "ส่งต่อโรงพยาบาล";

/** ผลที่บันทึกหลังส่งต่อ ข้อความนี้แสดงต่ออาจารย์ผู้ส่งต่อได้ ต่างจากบันทึกภายใน */
export const HOSPITAL_OUTCOME_LABEL = {
  ARRIVED: "ไปโรงพยาบาลแล้ว",
  NOT_ARRIVED: "ยังไม่ได้ไปโรงพยาบาล",
  UNREACHABLE: "ติดต่อนักศึกษาไม่ได้",
  STOPPED: "ยุติการติดตามผลโรงพยาบาล",
} as const;

export type HospitalOutcome = keyof typeof HOSPITAL_OUTCOME_LABEL;
export const HOSPITAL_OUTCOMES = Object.keys(HOSPITAL_OUTCOME_LABEL) as [HospitalOutcome, ...HospitalOutcome[]];

/** แปลงเหตุผลปิดเคสกลับเป็นผลล่าสุด null = ยังไม่บันทึก */
export function hospitalOutcomeOf(closedReason: string | null): HospitalOutcome | null {
  return HOSPITAL_OUTCOMES.find((key) => HOSPITAL_OUTCOME_LABEL[key] === closedReason) ?? null;
}

/** ไปโรงพยาบาลแล้วยังต้องติดตามรายสัปดาห์ตามแนวทางกลุ่มป่วย */
export const HOSPITAL_FOLLOW_UP_DAYS = 7;

/** ยังต้องตามต่อจนกว่าจะยุติโดยระบุเหตุผล การไปถึงโรงพยาบาลไม่ใช่การสิ้นสุด */
export const needsHospitalFollowUp = (closedReason: string | null): boolean => hospitalOutcomeOf(closedReason) !== "STOPPED";

/** วันติดตามครั้งถัดไปหลังไปถึงโรงพยาบาล ผลอื่นคืน null เพราะต้องตามทันที ไม่เชื่อกำหนดเดิมของเคสที่ไกลกว่า 7 วัน */
export function hospitalDueAt(row: { closedReason: string | null; followUpDueAt: Date | null; updatedAt: Date }): Date | null {
  if (hospitalOutcomeOf(row.closedReason) !== "ARRIVED") return null;
  const latest = followUpDueFrom(row.updatedAt, HOSPITAL_FOLLOW_UP_DAYS);
  return row.followUpDueAt && row.followUpDueAt < latest ? row.followUpDueAt : latest;
}

/** เคสของทีมสุขภาพจิตที่ส่งโรงพยาบาลแล้ว ผลอยู่ในฟิลด์เข้ารหัสจึงกรองต่อหลังอ่าน */
export const hospitalReferredWhere = {
  target: ReferralTarget.COUNSELING_CENTER,
  status: ReferralStatus.CLOSED,
  hospitalReferredAt: { not: null },
} satisfies Prisma.CaseReferralWhereInput;

/** ตัดเคสโรงพยาบาลที่นักศึกษากลับเข้ามาเป็นเคสใหม่และมีผู้รับแล้ว เพื่อไม่ให้เตือนซ้ำสองทาง */
export async function withoutResumedCare<T extends { studentId: string; hospitalReferredAt: Date | null }>(rows: T[]): Promise<T[]> {
  if (!rows.length) return rows;
  const resumed = await prisma.caseReferral.groupBy({
    by: ["studentId"],
    where: {
      studentId: { in: [...new Set(rows.map(({ studentId }) => studentId))] },
      target: ReferralTarget.COUNSELING_CENTER, acceptedByUserId: { not: null },
    },
    _max: { createdAt: true },
  });
  const latest = new Map(resumed.map(({ studentId, _max }) => [studentId, _max.createdAt]));
  return rows.filter(({ studentId, hospitalReferredAt }) => {
    const createdAt = latest.get(studentId);
    return !createdAt || !hospitalReferredAt || createdAt <= hospitalReferredAt;
  });
}
