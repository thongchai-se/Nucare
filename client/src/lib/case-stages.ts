import type { StudentCareStatus } from "./care-level";

/** ขั้นของการติดตามเคส เรียงตามลำดับงานจริง */
export const CASE_STAGES = ["contact", "accept", "active", "closed"] as const;
export type CaseStage = (typeof CASE_STAGES)[number];

/** สีที่อยู่ในขั้นกำลังติดตาม สีฟ้าคือปิดแล้วจึงแยกเป็นขั้นของตัวเอง */
export const ACTIVE_CARE_STATUSES: readonly StudentCareStatus[] = ["RED", "ORANGE", "YELLOW", "GREEN", "UNSET"];

/** อ่านขั้นจาก URL รวมที่อยู่ของเมนูเดิม (เคสส่งต่อ ผลที่ควรทบทวน) ที่อาจถูกบันทึกไว้ */
export function parseCaseStage(params: { view: string | null; stage: string | null; status: string | null }): CaseStage {
  const stage = CASE_STAGES.find((item) => item === params.stage);
  if (stage) return stage;
  if (params.view === "welfare") return params.status === "ACCEPTED" ? "active" : "accept";
  return "contact";
}

/** สีแรกที่มีเคส เรียงจากสีแดง ใช้เมื่อผู้ใช้ยังไม่ได้เลือกสีเอง ไม่ให้เปิดมาเจอตารางว่าง */
export function firstColorWithCases(counts: Record<StudentCareStatus, number>): StudentCareStatus {
  return ACTIVE_CARE_STATUSES.find((status) => counts[status] > 0) ?? "RED";
}

/** จำนวนของสองขั้นที่มาจากรายการติดตาม null ระหว่างโหลด */
export function monitorStageCounts(counts: Record<StudentCareStatus, number> | null): { active: number; closed: number } {
  if (!counts) return { active: 0, closed: 0 };
  return { active: ACTIVE_CARE_STATUSES.reduce((sum, status) => sum + counts[status], 0), closed: counts.BLUE };
}
