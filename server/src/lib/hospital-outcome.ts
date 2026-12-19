import { ReferralStatus, ReferralTarget, type Prisma } from "@prisma/client";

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

/** ยังต้องตามต่อจนกว่าจะไปถึงหรือยุติโดยระบุเหตุผล */
export function needsHospitalFollowUp(closedReason: string | null): boolean {
  const outcome = hospitalOutcomeOf(closedReason);
  return outcome !== "ARRIVED" && outcome !== "STOPPED";
}

/** เคสของศูนย์ให้คำปรึกษาที่ส่งโรงพยาบาลแล้ว ผลอยู่ในฟิลด์เข้ารหัสจึงกรองต่อหลังอ่าน */
export const hospitalReferredWhere = {
  target: ReferralTarget.COUNSELING_CENTER,
  status: ReferralStatus.CLOSED,
  hospitalReferredAt: { not: null },
} satisfies Prisma.CaseReferralWhereInput;
