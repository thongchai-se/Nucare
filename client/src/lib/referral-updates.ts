export type ReferralUpdateAlert = {
  id: string;
  type: string;
  status: string;
  sourceType: string | null;
  title: string;
  message: string;
  createdAt: string;
};

/** เฉพาะความคืบหน้าของเคสส่งต่อที่ยังไม่รับทราบ */
export function selectReferralUpdates(alerts: readonly ReferralUpdateAlert[]): ReferralUpdateAlert[] {
  return alerts.filter((item) =>
    item.status === "OPEN" && item.type === "ADVISOR_FOLLOW_UP" && item.sourceType === "CaseReferral");
}
