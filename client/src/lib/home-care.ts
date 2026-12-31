import type { ReferralTarget } from "@/components/advisor/types";
import type { RiskLevelKey } from "./risk-labels";

/** แนวทางดูแลตามกลุ่มใน TOR ข้อ 6.4 เป็นคำแนะนำ ระบบไม่ได้ตั้งรอบให้เอง */
export const CARE_MAP_GROUPS: ReadonlyArray<{ key: RiskLevelKey; steps: readonly string[] }> = [
  { key: "high", steps: ["พบผู้เชี่ยวชาญ", "ติดตามทุกสัปดาห์"] },
  { key: "medium", steps: ["พบอาจารย์ที่ปรึกษา", "ประเมินซ้ำทุกเดือน"] },
  { key: "normal", steps: ["ร่วมกิจกรรมส่งเสริมสุขภาพใจ", "ประเมินปีละ 2 ครั้ง"] },
  { key: "none", steps: ["ชวนทำแบบประเมิน"] },
];

/** นับนักศึกษาในที่ปรึกษาตามผลประเมินล่าสุด */
export function countCareGroups(students: readonly { riskLevel: RiskLevelKey }[]): Record<RiskLevelKey, number> {
  const counts: Record<RiskLevelKey, number> = { high: 0, medium: 0, normal: 0, none: 0 };
  for (const { riskLevel } of students) counts[riskLevel] += 1;
  return counts;
}

export type ConsultationDraft = {
  studentId: string;
  /** นักศึกษาอยู่ในที่ปรึกษาของผู้ส่งหรือไม่ เซิร์ฟเวอร์ตรวจซ้ำเสมอ */
  ownAdvisee: boolean;
  target: ReferralTarget;
  detail: string;
  isUrgent: boolean;
};

/**
 * เลือกช่องทางตามสิทธิ์: นักศึกษาในที่ปรึกษาส่งถึงทีมดูแลได้โดยตรง
 * คนอื่นส่งเป็นข้อสังเกตถึงอาจารย์ที่ปรึกษาของเขา ผู้ส่งจึงไม่เห็นข้อมูลเคส
 */
export function buildConsultationRequest(draft: ConsultationDraft, today: string): { url: string; body: Record<string, unknown> } {
  const detail = draft.detail.trim();
  return draft.ownAdvisee
    ? {
        url: `/api/advisor/students/${encodeURIComponent(draft.studentId)}/referrals`,
        body: { target: draft.target, reason: detail, isUrgent: draft.isUrgent },
      }
    : {
        url: "/api/advisor/observation-records",
        body: {
          studentId: draft.studentId, observedAt: today, category: "ขอปรึกษาการดูแลนักศึกษา",
          details: detail, severity: draft.isUrgent ? "HIGH" : "MEDIUM",
        },
      };
}

/** ค้นชื่อหรือรหัสในรายชื่อที่โหลดไว้แล้ว ไม่สนขีดในรหัส */
export function filterAdvisees<T extends { name: string; studentId: string | null }>(students: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  const code = needle.replace(/-/g, "");
  return needle
    ? students.filter(({ name, studentId }) =>
        name.toLowerCase().includes(needle) || (code !== "" && (studentId ?? "").replace(/-/g, "").toLowerCase().includes(code)))
    : [...students];
}
