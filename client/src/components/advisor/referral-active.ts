import type { AdvisorReferralItem, OtherActiveReferral, ReferralStatus, ReferralTarget } from "./types";

/** เคสส่งต่อที่ยังไม่ปิด — ห้ามกดส่งต่อซ้ำ */
export function hasActiveReferral(status: ReferralStatus | null | undefined): boolean {
  return status === "PENDING" || status === "ACCEPTED";
}

type Progress = Pick<AdvisorReferralItem, "status" | "hospitalOpen" | "hospitalReferredAt" | "hospitalOutcome">;

/** ยังมีทีมดูแลอยู่ นับเคสที่ส่งโรงพยาบาลแล้วแต่ผู้เชี่ยวชาญยังไม่ยุติการติดตามด้วย แม้เคสในระบบปิดแล้ว */
export const referralInProgress = ({ status, hospitalOpen }: Progress): boolean => hasActiveReferral(status) || Boolean(hospitalOpen);

/** กลุ่มที่แสดงให้อาจารย์เห็น เคสที่ยังติดตามหลังส่งโรงพยาบาลอยู่ในกลุ่มกำลังดูแล */
export const referralStage = (referral: Progress): ReferralStatus =>
  referral.status === "CLOSED" && referral.hospitalOpen ? "ACCEPTED" : referral.status;

export const referralStatusLabel = (referral: Progress, labels: Record<ReferralStatus, { label: string }>): string =>
  referral.hospitalReferredAt ? referral.hospitalOutcome ?? "ส่งต่อโรงพยาบาล" : labels[referral.status].label;

type TargetRow = Pick<OtherActiveReferral, "target" | "status" | "canReferAgain">;
const REFERRAL_TARGETS: readonly ReferralTarget[] = ["COUNSELING_CENTER", "STUDENT_DEVELOPMENT"];

/** งานพัฒนานักศึกษารับเรื่องเพิ่มได้เมื่อเรื่องก่อนมีผู้รับแล้ว หน่วยงานอื่นกันไว้จนกว่าจะปิดเคส */
function blocksNewReferral({ target, status, canReferAgain }: TargetRow): boolean {
  if (canReferAgain) return false;
  return target === "STUDENT_DEVELOPMENT" ? status === "PENDING" : hasActiveReferral(status);
}

/** ปลายทางที่ยังส่งได้ — ปิดเฉพาะหน่วยงานที่ยังรับเรื่องใหม่ไม่ได้ เพื่อไม่ขวางการส่งต่ออีกหน่วยงาน */
export function availableReferralTargets(
  others: readonly TargetRow[] = []
): ReferralTarget[] {
  return REFERRAL_TARGETS.filter(
    (target) => !others.some((referral) => referral.target === target && blocksNewReferral(referral))
  );
}

/** ปลายทางที่ยังส่งได้ของนักศึกษาคนหนึ่ง นับทั้งเรื่องที่ตนส่งและเรื่องที่คนอื่นส่ง */
export function referralTargetsForStudent(
  own: readonly AdvisorReferralItem[],
  studentId: string,
  others: readonly TargetRow[] = []
): ReferralTarget[] {
  return availableReferralTargets([...own.filter((referral) => referral.studentId === studentId), ...others]);
}

/**
 * เลือกเคสส่งต่อที่ควรใช้ตัดสินใจปุ่มส่งต่อ — ถ้ามีเคสเปิดอยู่ให้ใช้เคสนั้น
 * ไม่ใช้ CLOSED ล่าสุดบังคับทับเคสเปิดที่เก่ากว่า
 */
export function pickReferralForStudent(
  referrals: readonly AdvisorReferralItem[],
  studentId: string
): AdvisorReferralItem | undefined {
  let active: AdvisorReferralItem | undefined;
  let latest: AdvisorReferralItem | undefined;

  for (const referral of referrals) {
    if (referral.studentId !== studentId) {
      continue;
    }
    if (!latest) {
      latest = referral;
    }
    if (!active && hasActiveReferral(referral.status)) {
      active = referral;
      break;
    }
  }

  return active ?? latest;
}
