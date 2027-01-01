import { CareLevel, ReferralStatus } from "@prisma/client";

/**
 * จำนวนวันของรอบติดตามที่เลือกได้ในแต่ละสี ตามเกณฑ์ที่อาจารย์กำหนด
 * แดง 1-4 สัปดาห์ ส้ม 1-2 เดือน เหลือง 3 เดือน เขียวดูแลตามปกติจึงไม่มีรอบ
 * ต้องตรงกับ CARE_LEVELS ใน client/src/lib/care-level.ts
 */
const LEVEL_DAYS: Record<CareLevel, readonly number[]> = {
  RED: [7, 14, 21, 28],
  ORANGE: [30, 60],
  YELLOW: [90],
  GREEN: [],
};

export const getLevelDays = (level: CareLevel) => LEVEL_DAYS[level];

/** สถานะการติดตามระดับนักศึกษา ฟ้าคือปิดเคสแล้ว UNSET คือมีเคสเปิดที่ผู้ดูแลยังไม่เลือกสี */
export const STUDENT_CARE_STATUSES = ["RED", "ORANGE", "YELLOW", "UNSET", "GREEN", "BLUE"] as const;
export type StudentCareStatus = (typeof STUDENT_CARE_STATUSES)[number];

export type CareCaseRow = {
  studentId: string;
  status: ReferralStatus;
  careLevel: CareLevel | null;
  followUpDueAt: Date | null;
  /** ส่งโรงพยาบาลแล้วและผู้เชี่ยวชาญยังติดตามรายสัปดาห์ */
  hospitalCare?: boolean;
};

/** สีของเคสเดียว เคสที่ปิดแล้วเป็นสีฟ้า ยกเว้นเคสที่ยังติดตามหลังส่งโรงพยาบาลซึ่งเป็นสีแดงเพราะติดตามรายสัปดาห์ */
export const caseCareStatus = ({ status, careLevel, hospitalCare }: Pick<CareCaseRow, "status" | "careLevel" | "hospitalCare">): StudentCareStatus =>
  hospitalCare ? "RED" : status === ReferralStatus.CLOSED ? "BLUE" : (status === ReferralStatus.ACCEPTED && careLevel) || "UNSET";

/** รวมทุกเคสเป็นสีเดียวต่อคน ใช้สีที่ต้องติดตามถี่ที่สุด และกำหนดที่ใกล้ที่สุดของเคสที่ยังเปิด */
export function summarizeStudentCare(rows: readonly CareCaseRow[]) {
  const byStudent = new Map<string, { status: StudentCareStatus; dueAt: Date | null }>();
  for (const row of rows) {
    const status = caseCareStatus(row);
    const dueAt = row.status === ReferralStatus.ACCEPTED || row.hospitalCare ? row.followUpDueAt : null;
    const current = byStudent.get(row.studentId);
    if (!current) {
      byStudent.set(row.studentId, { status, dueAt });
      continue;
    }
    if (STUDENT_CARE_STATUSES.indexOf(status) < STUDENT_CARE_STATUSES.indexOf(current.status)) current.status = status;
    if (dueAt && (!current.dueAt || dueAt < current.dueAt)) current.dueAt = dueAt;
  }
  return byStudent;
}

/** จำนวนนักศึกษาในแต่ละสี */
export function countStudentCare(care: ReadonlyMap<string, { status: StudentCareStatus }>) {
  const counts = Object.fromEntries(STUDENT_CARE_STATUSES.map((status) => [status, 0])) as Record<StudentCareStatus, number>;
  for (const { status } of care.values()) counts[status]++;
  return counts;
}
